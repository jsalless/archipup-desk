import asyncio
import json
import logging
import math
from datetime import date, datetime, timedelta, timezone
from typing import Any

import httpx
from fastapi import APIRouter, Depends, HTTPException, Query, status

from app.config import ROBLOX_API_KEY, ROBLOX_PROJECT_UNIVERSES_JSON
from app.database import db, get_supabase_client
from app.routes.auth import get_current_token

logger = logging.getLogger("uvicorn")

router = APIRouter(prefix="/api/operacional", tags=["Operacional"])
ROBLOX_ANALYTICS_URL = "https://apis.roblox.com/analytics-query-api"
MAX_OPERATION_POLLS = 20
OPERATION_POLL_INTERVAL_SECONDS = 1


def _parse_project_universe_map(raw_value: str) -> dict[str, str]:
    try:
        mapping = json.loads(raw_value)
    except json.JSONDecodeError as error:
        logger.error("ROBLOX_PROJECT_UNIVERSES_JSON is not valid JSON.")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="A configuração de jogos Roblox no backend está inválida.",
        ) from error

    if not isinstance(mapping, dict):
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="A configuração de jogos Roblox precisa ser um objeto JSON.",
        )

    normalized: dict[str, str] = {}
    for project_key, universe_id in mapping.items():
        if isinstance(universe_id, int) and not isinstance(universe_id, bool):
            universe_id = str(universe_id)
        if (
            not isinstance(project_key, str)
            or not project_key.strip()
            or not isinstance(universe_id, str)
            or not universe_id.isdigit()
        ):
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail="A configuração de jogos Roblox contém um ID inválido.",
            )
        normalized[project_key.strip()] = universe_id

    return normalized


def _extract_metric_points(response_payload: dict[str, Any], metric: str) -> dict[str, float]:
    values = response_payload.get("values")
    if not isinstance(values, list):
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=f"A resposta da métrica {metric} veio em um formato inesperado.",
        )

    points: dict[str, float] = {}
    for series in values:
        data_points = series.get("dataPoints") if isinstance(series, dict) else None
        if not isinstance(data_points, list):
            continue

        for data_point in data_points:
            if not isinstance(data_point, dict):
                continue
            timestamp = data_point.get("time")
            value = data_point.get("value")
            if (
                not isinstance(timestamp, str)
                or isinstance(value, bool)
                or not isinstance(value, (int, float))
            ):
                raise HTTPException(
                    status_code=status.HTTP_502_BAD_GATEWAY,
                    detail=f"A resposta da métrica {metric} contém um ponto inválido.",
                )
            if not math.isfinite(float(value)):
                raise HTTPException(
                    status_code=status.HTTP_502_BAD_GATEWAY,
                    detail=f"A resposta da métrica {metric} contém um valor inválido.",
                )

            try:
                point_date = datetime.fromisoformat(
                    timestamp.replace("Z", "+00:00")
                ).date().isoformat()
            except ValueError as error:
                raise HTTPException(
                    status_code=status.HTTP_502_BAD_GATEWAY,
                    detail=f"A resposta da métrica {metric} contém uma data inválida.",
                ) from error

            points[point_date] = points.get(point_date, 0) + float(value)

    return points


def _raise_roblox_response_error(response: httpx.Response, metric: str) -> None:
    if response.status_code == status.HTTP_403_FORBIDDEN:
        detail = "A chave Roblox não tem acesso à experiência ou à permissão universe.analytics:read."
    elif response.status_code == status.HTTP_429_TOO_MANY_REQUESTS:
        detail = "A API Roblox limitou as consultas. Aguarde um pouco e tente novamente."
    else:
        detail = f"A API Roblox recusou a consulta de {metric} (HTTP {response.status_code})."
        try:
            response_body = response.json()
        except ValueError:
            response_body = {}
        error_body = (
            response_body.get("error", {})
            if isinstance(response_body, dict)
            else {}
        )
        if isinstance(error_body, dict) and error_body.get("message"):
            detail = f"{detail} {error_body['message']}"

    logger.warning(
        "Roblox Analytics returned HTTP %s for metric %s.",
        response.status_code,
        metric,
    )
    raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=detail)


async def _validate_supabase_token(token: str) -> None:
    try:
        auth_result = await asyncio.to_thread(
            lambda: get_supabase_client().auth.get_user(token)
        )
    except Exception as error:
        logger.warning(
            "Could not validate Supabase token for Operational dashboard (%s).",
            type(error).__name__,
        )
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Sessão inválida. Entre novamente para ver as métricas.",
        ) from error

    if not auth_result or not auth_result.user:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Sessão inválida. Entre novamente para ver as métricas.",
        )


async def _query_roblox_metric(
    client: httpx.AsyncClient,
    universe_id: str,
    metric: str,
    start_date: date,
    end_date: date,
) -> dict[str, float]:
    url = f"{ROBLOX_ANALYTICS_URL}/v1/universes/{universe_id}/metrics"
    headers = {"x-api-key": ROBLOX_API_KEY}
    request_body = {
        "metric": metric,
        "granularity": "OneDay",
        "startTime": f"{start_date.isoformat()}T00:00:00Z",
        "endTime": f"{(end_date + timedelta(days=1)).isoformat()}T00:00:00Z",
    }

    response = await client.post(url, headers=headers, json=request_body)
    if response.status_code not in (status.HTTP_200_OK, status.HTTP_202_ACCEPTED):
        _raise_roblox_response_error(response, metric)

    try:
        operation = response.json()
    except ValueError as error:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="A API Roblox retornou uma resposta inválida.",
        ) from error

    for _ in range(MAX_OPERATION_POLLS):
        if not isinstance(operation, dict):
            raise HTTPException(
                status_code=status.HTTP_502_BAD_GATEWAY,
                detail="A API Roblox retornou uma resposta inválida.",
            )
        if operation.get("done") is True:
            break
        operation_path = operation.get("path")
        if not isinstance(operation_path, str) or not operation_path.strip():
            raise HTTPException(
                status_code=status.HTTP_502_BAD_GATEWAY,
                detail="A consulta Roblox não retornou um identificador para acompanhar.",
            )

        await asyncio.sleep(OPERATION_POLL_INTERVAL_SECONDS)
        poll_url = f"{ROBLOX_ANALYTICS_URL}/{operation_path.lstrip('/')}"
        response = await client.get(poll_url, headers=headers)
        if response.status_code != status.HTTP_200_OK:
            _raise_roblox_response_error(response, metric)
        try:
            operation = response.json()
        except ValueError as error:
            raise HTTPException(
                status_code=status.HTTP_502_BAD_GATEWAY,
                detail="A API Roblox retornou uma resposta inválida.",
            ) from error
    else:
        raise HTTPException(
            status_code=status.HTTP_504_GATEWAY_TIMEOUT,
            detail="A consulta Roblox demorou demais para concluir. Tente novamente.",
        )

    if operation.get("error"):
        error = operation["error"]
        message = error.get("message") if isinstance(error, dict) else None
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=message or f"A consulta Roblox de {metric} falhou.",
        )

    result = operation.get("response")
    if not isinstance(result, dict):
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=f"A API Roblox não retornou dados para {metric}.",
        )
    return _extract_metric_points(result, metric)


@router.get("/metrics")
async def get_operational_metrics(
    project_ids: list[str] = Query(...),
    start_date: date = Query(...),
    end_date: date = Query(...),
    token: str = Depends(get_current_token),
):
    await _validate_supabase_token(token)

    if not ROBLOX_API_KEY:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Integração Roblox não configurada. Defina ROBLOX_API_KEY no ambiente do backend.",
        )
    if start_date > end_date:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="A data inicial precisa ser anterior ou igual à data final.",
        )

    today = datetime.now(timezone.utc).date()
    if end_date > today:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="A data final não pode estar no futuro.",
        )
    if start_date < today - timedelta(days=1468):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="O período excede o histórico de métricas disponível na API Roblox.",
        )
    if db is None:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Banco de dados não conectado.",
        )

    if len(project_ids) > 4:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Selecione no máximo 4 projetos para comparar.",
        )
    if any(not project_id.strip() for project_id in project_ids):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="A lista de projetos contém um ID vazio.",
        )
    if len(set(project_ids)) != len(project_ids):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="A lista de projetos não pode conter duplicatas.",
        )

    projects = []
    for project_id in project_ids:
        project = await db.project.find_unique(where={"id": project_id})
        if not project:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Projeto não encontrado: {project_id}.",
            )
        projects.append(project)

    project_universes = _parse_project_universe_map(ROBLOX_PROJECT_UNIVERSES_JSON)
    project_universe_pairs = [
        (
            project,
            project_universes.get(str(project.id))
            or project_universes.get(project.name),
        )
        for project in projects
    ]
    unlinked_projects = [
        project.name
        for project, universe_id in project_universe_pairs
        if not universe_id
    ]
    if unlinked_projects:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=(
                f'Os projetos {", ".join(f"{name!r}" for name in unlinked_projects)} '
                "ainda não estão vinculados a jogos Roblox. Configure seus Universe IDs "
                "em ROBLOX_PROJECT_UNIVERSES_JSON no backend."
            ),
        )

    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(20.0)) as client:
            async def load_project_metrics(project, universe_id):
                revenue_points, active_players_points = await asyncio.gather(
                    _query_roblox_metric(
                        client, universe_id, "DailyRevenue", start_date, end_date
                    ),
                    _query_roblox_metric(
                        client, universe_id, "DailyActiveUsers", start_date, end_date
                    ),
                )

                revenue_values = [
                    value
                    for day, value in revenue_points.items()
                    if start_date.isoformat() <= day <= end_date.isoformat()
                ]
                active_players_values = [
                    value
                    for day, value in active_players_points.items()
                    if start_date.isoformat() <= day <= end_date.isoformat()
                ]
                series = []
                for offset in range((end_date - start_date).days + 1):
                    day = (start_date + timedelta(days=offset)).isoformat()
                    series.append(
                        {
                            "date": day,
                            "revenue_robux": revenue_points.get(day),
                            "daily_active_users": active_players_points.get(day),
                        }
                    )

                return {
                    "project": {"id": project.id, "name": project.name},
                    "summary": {
                        "revenue_robux_total": (
                            sum(revenue_values) if revenue_values else None
                        ),
                        "average_daily_active_users": (
                            sum(active_players_values) / len(active_players_values)
                            if active_players_values
                            else None
                        ),
                    },
                    "series": series,
                }

            project_metrics = await asyncio.gather(
                *(
                    load_project_metrics(project, universe_id)
                    for project, universe_id in project_universe_pairs
                )
            )
    except httpx.RequestError as error:
        logger.error("Could not reach Roblox Analytics API: %s", type(error).__name__)
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Não foi possível conectar à API de Analytics do Roblox.",
        ) from error

    return {"projects": project_metrics}
