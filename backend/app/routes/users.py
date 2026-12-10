import asyncio
import logging
import secrets
from datetime import datetime
from fastapi import APIRouter, Depends, HTTPException, status
from typing import List
from app.database import get_supabase_admin_client, db
from app.routes.auth import get_current_user, sanitize_user_metadata
from app.schemas.auth import (
    UserCreateRequest,
    UserUpdateRequest,
    UserResponse,
    MessageResponse
)

logger = logging.getLogger("uvicorn")

router = APIRouter(prefix="/api/users", tags=["Usuários"])

@router.post("", response_model=UserResponse, status_code=status.HTTP_201_CREATED)
@router.post("/", response_model=UserResponse, status_code=status.HTTP_201_CREATED)
async def create_user(data: UserCreateRequest):
    """
    Rota dedicada para criação de usuário no Supabase e no banco PostgreSQL via Prisma.
    Permite definir papel (role), nome, sobrenome e confirmação automática de e-mail.
    """
    first_name = (data.first_name or "").strip()
    last_name = (data.last_name or "").strip()

    if not first_name and data.name:
        parts = data.name.strip().split(" ", 1)
        first_name = parts[0]
        last_name = parts[1] if len(parts) > 1 else ""

    full_name = f"{first_name} {last_name}".strip() if (first_name or last_name) else (data.name or "")

    admin_client = get_supabase_admin_client()

    try:
        password_to_set = data.password or secrets.token_urlsafe(24)
        user_attributes = {
            "email": data.email,
            "password": password_to_set,
            "email_confirm": data.email_confirm,
            "user_metadata": {
                "first_name": first_name,
                "last_name": last_name,
                "full_name": full_name
            },
            "app_metadata": {
                "role": data.role or "cliente"
            }
        }

        res = admin_client.auth.admin.create_user(user_attributes)
        user = res.user

        # Salva ou atualiza no Prisma
        if db is not None:
            try:
                await db.user.upsert(
                    where={"email": data.email},
                    data={
                        "create": {
                            "id": user.id,
                            "email": data.email,
                            "firstName": first_name,
                            "lastName": last_name or "",
                            "role": data.role or "cliente"
                        },
                        "update": {
                            "firstName": first_name,
                            "lastName": last_name or "",
                            "role": data.role or "cliente"
                        }
                    }
                )
            except Exception as prisma_err:
                logger.error(f"Erro ao salvar usuário no Prisma: {prisma_err}")

        role = (user.app_metadata or {}).get("role", data.role or "cliente")

        return UserResponse(
            id=user.id,
            email=user.email or data.email,
            first_name=first_name,
            last_name=last_name,
            full_name=full_name,
            role=role,
            created_at=str(user.created_at) if hasattr(user, "created_at") else None,
            user_metadata=user.user_metadata,
            app_metadata=user.app_metadata
        )

    except Exception as e:
        error_msg = str(e)
        if "already registered" in error_msg or "already exists" in error_msg:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Já existe um usuário cadastrado com este e-mail."
            )
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Erro ao criar usuário: {error_msg}"
        )

@router.get("", response_model=List[UserResponse])
@router.get("/", response_model=List[UserResponse])
async def list_users():
    """
    Lista os usuários cadastrados no Supabase Auth.
    """
    admin_client = get_supabase_admin_client()

    try:
        db_users_by_id = {}
        if db is not None:
            try:
                for du in await db.user.find_many():
                    db_users_by_id[du.id] = du
            except Exception as db_err:
                logger.warning(f"Erro ao buscar avatares no Prisma: {db_err}")

        users = admin_client.auth.admin.list_users()
        result = []
        for u in users:
            meta = u.user_metadata or {}
            db_u = db_users_by_id.get(u.id)
            first_name = (db_u.firstName if db_u else None) or meta.get("first_name")
            last_name = (db_u.lastName if db_u else None) or meta.get("last_name")
            full_name = meta.get("full_name") or (f"{first_name} {last_name}".strip() if (first_name or last_name) else None)
            role = (db_u.role if db_u else None) or (u.app_metadata or {}).get("role", "cliente")
            default_avatar = (getattr(db_u, "defaultAvatar", None) if db_u else None) or meta.get("default_avatar") or "/Avatar1.svg"
            avatar_url = (getattr(db_u, "avatarUrl", None) if db_u else None) or default_avatar
            result.append(UserResponse(
                id=u.id,
                email=u.email or "",
                first_name=first_name,
                last_name=last_name,
                full_name=full_name,
                role=role,
                avatar_url=avatar_url,
                default_avatar=default_avatar,
                created_at=str(u.created_at) if hasattr(u, "created_at") else None,
                user_metadata=u.user_metadata,
                app_metadata=u.app_metadata
            ))
        return result
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Erro ao listar usuários: {str(e)}"
        )

@router.get("/{user_id}", response_model=UserResponse)
async def get_user_by_id(user_id: str):
    """
    Obtém os detalhes de um usuário específico pelo ID (via Prisma PostgreSQL e Supabase Auth).
    """
    admin_client = get_supabase_admin_client()

    db_user = None
    if db is not None:
        try:
            if "@" in user_id:
                db_user = await db.user.find_unique(where={"email": user_id})
            else:
                db_user = await db.user.find_unique(where={"id": user_id})
        except Exception as e:
            logger.warning(f"Erro ao buscar usuário no Prisma: {e}")

    auth_user = None
    target_id = db_user.id if db_user else user_id
    try:
        res = admin_client.auth.admin.get_user_by_id(target_id)
        auth_user = res.user
    except Exception:
        pass

    if not db_user and not auth_user:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Usuário '{user_id}' não foi encontrado."
        )

    meta = (auth_user.user_metadata if auth_user else {}) or {}
    first_name = (db_user.firstName if db_user else None) or meta.get("first_name")
    last_name = (db_user.lastName if db_user else None) or meta.get("last_name")
    full_name = meta.get("full_name") or (f"{first_name} {last_name}".strip() if (first_name or last_name) else None)
    email = (db_user.email if db_user else None) or (auth_user.email if auth_user else "")
    role = (db_user.role if db_user else None) or ((auth_user.app_metadata or {}).get("role") if auth_user else "cliente")
    default_avatar = (
        (getattr(db_user, "defaultAvatar", None) if db_user else None) or
        meta.get("default_avatar") or
        "/Avatar1.svg"
    )
    avatar_url = (
        (getattr(db_user, "avatarUrl", None) if db_user else None) or
        meta.get("avatar_url") or
        default_avatar
    )
    final_id = db_user.id if db_user else (auth_user.id if auth_user else user_id)
    created_at = str(db_user.createdAt) if db_user else (str(auth_user.created_at) if auth_user and hasattr(auth_user, "created_at") else None)

    return UserResponse(
        id=final_id,
        email=email,
        first_name=first_name,
        last_name=last_name,
        full_name=full_name,
        avatar_url=avatar_url,
        default_avatar=default_avatar,
        role=role or "cliente",
        created_at=created_at,
        user_metadata=meta,
        app_metadata=auth_user.app_metadata if auth_user else None
    )


@router.get("/{user_id}/contributions")
async def get_user_contributions(user_id: str, period: str = "year"):
    """
    Retorna a contagem de tarefas concluídas (status='done') atribuídas ao usuário,
    agrupadas por ano (meses), mês (dias) ou semana (dias da semana).
    """
    if db is None:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Banco de dados não conectado.",
        )

    from datetime import timezone, timedelta
    import calendar

    now = datetime.now(timezone.utc)
    tasks = await db.task.find_many(
        where={"assigneeId": user_id, "status": "done"},
    )

    if period == "week":
        # Domingo a Sábado da semana atual
        start_of_week = (now - timedelta(days=(now.weekday() + 1) % 7)).replace(
            hour=0, minute=0, second=0, microsecond=0
        )
        end_of_week = start_of_week + timedelta(days=7)
        labels = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"]
        counts = [0] * 7
        for t in tasks:
            dt = t.updatedAt or t.createdAt
            if dt and start_of_week <= dt < end_of_week:
                idx = (dt.weekday() + 1) % 7
                counts[idx] += 1
        buckets = [{"label": labels[i], "count": counts[i]} for i in range(7)]
    elif period == "month":
        days_in_month = calendar.monthrange(now.year, now.month)[1]
        counts = [0] * days_in_month
        for t in tasks:
            dt = t.updatedAt or t.createdAt
            if dt and dt.year == now.year and dt.month == now.month:
                counts[dt.day - 1] += 1
        buckets = [{"label": str(i + 1), "count": counts[i]} for i in range(days_in_month)]
    else:
        period = "year"
        labels = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"]
        counts = [0] * 12
        for t in tasks:
            dt = t.updatedAt or t.createdAt
            if dt and dt.year == now.year:
                counts[dt.month - 1] += 1
        buckets = [{"label": labels[i], "count": counts[i]} for i in range(12)]

    return {
        "period": period,
        "total": sum(b["count"] for b in buckets),
        "buckets": buckets,
    }


@router.get("/{user_id}/projects")
async def get_user_projects(user_id: str):
    """
    Retorna os projetos dos quais o usuário participa (via equipes).
    """
    if db is None:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Banco de dados não conectado.",
        )

    teams = await db.team.find_many(
        where={
            "OR": [
                {"ownerId": user_id},
                {"members": {"some": {"id": user_id}}},
            ]
        },
        include={"project": True},
    )

    seen_ids = set()
    projects = []
    for team in teams:
        proj = getattr(team, "project", None)
        if not proj or proj.id in seen_ids:
            continue
        seen_ids.add(proj.id)
        projects.append(
            {
                "id": proj.id,
                "name": proj.name,
                "description": getattr(proj, "description", None),
                "image_url": getattr(proj, "imageUrl", None)
                or getattr(proj, "image_url", None),
                "created_at": str(proj.createdAt)
                if getattr(proj, "createdAt", None)
                else None,
            }
        )

    projects.sort(key=lambda p: p.get("created_at") or "", reverse=True)
    return {"projects": projects}

@router.patch("/{user_id}", response_model=UserResponse)
@router.put("/{user_id}", response_model=UserResponse)
async def update_user(user_id: str, data: UserUpdateRequest):
    """
    Atualiza informações do usuário (nome, sobrenome, email, senha, foto de perfil, avatar default) no Supabase Auth e no Prisma.
    """
    admin_client = get_supabase_admin_client()

    # Busca usuário no Supabase Auth
    try:
        res = admin_client.auth.admin.get_user_by_id(user_id)
        auth_user = res.user
    except Exception:
        auth_user = None

    if not auth_user and db is not None:
        db_user = await db.user.find_unique(where={"id": user_id})
        if not db_user:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Usuário não encontrado.")

    # Atualizações para o Supabase Auth
    auth_attrs = {}
    if data.email:
        auth_attrs["email"] = data.email
    if data.password:
        auth_attrs["password"] = data.password

    current_meta = (auth_user.user_metadata if auth_user else {}) or {}
    updated_meta = sanitize_user_metadata(current_meta)

    if data.first_name is not None:
        updated_meta["first_name"] = data.first_name
    if data.last_name is not None:
        updated_meta["last_name"] = data.last_name
    if data.first_name is not None or data.last_name is not None:
        fn = updated_meta.get("first_name", "")
        ln = updated_meta.get("last_name", "")
        updated_meta["full_name"] = f"{fn} {ln}".strip()

    if data.default_avatar is not None:
        updated_meta["default_avatar"] = data.default_avatar

    if data.avatar_url is not None:
        # Se for um avatar SVG pré-definido, salva como default_avatar também
        if data.avatar_url.lower().startswith("data:image/"):
            updated_meta["avatar_url"] = None
        elif data.avatar_url.lower().startswith("/avatar") and data.avatar_url.lower().endswith(".svg"):
            updated_meta["default_avatar"] = data.avatar_url
            updated_meta["avatar_url"] = data.avatar_url
        else:
            updated_meta["avatar_url"] = data.avatar_url
    elif data.default_avatar is not None:
        # Se avatar_url não foi passado mas default_avatar mudou e usuário não tem upload personalizado
        curr_avatar = updated_meta.get("avatar_url", "")
        if not curr_avatar or (curr_avatar.lower().startswith("/avatar") and curr_avatar.lower().endswith(".svg")):
            updated_meta["avatar_url"] = data.default_avatar

    if updated_meta != current_meta:
        auth_attrs["user_metadata"] = updated_meta

    if auth_user and auth_attrs:
        try:
            admin_client.auth.admin.update_user_by_id(user_id, auth_attrs)
        except Exception as e:
            logger.error(f"Erro ao atualizar usuário no Supabase Auth: {e}")
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))

    # Atualizações para o Prisma
    if db is not None:
        prisma_data = {}
        if data.first_name is not None:
            prisma_data["firstName"] = data.first_name
        if data.last_name is not None:
            prisma_data["lastName"] = data.last_name
        if data.email:
            prisma_data["email"] = data.email
        if data.avatar_url is not None:
            prisma_data["avatarUrl"] = data.avatar_url
        if data.default_avatar is not None:
            prisma_data["defaultAvatar"] = data.default_avatar
        elif data.avatar_url is not None and data.avatar_url.lower().startswith("/avatar") and data.avatar_url.lower().endswith(".svg"):
            prisma_data["defaultAvatar"] = data.avatar_url

        if prisma_data:
            try:
                await db.user.update(where={"id": user_id}, data=prisma_data)
            except Exception as e:
                logger.warning(f"Erro ao atualizar usuário no Prisma: {e}")

    return await get_user_by_id(user_id)

@router.delete("/{user_id}", response_model=MessageResponse)
async def delete_user(user_id: str):
    """
    Remove um usuário pelo ID.
    """
    admin_client = get_supabase_admin_client()

    try:
        admin_client.auth.admin.delete_user(user_id)
        if db is not None:
            try:
                await db.user.delete(where={"id": user_id})
            except Exception:
                pass
        return MessageResponse(message=f"Usuário {user_id} excluído com sucesso.")
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Erro ao excluir usuário: {str(e)}"
        )

@router.get("/me/activity")
async def get_current_user_activity(
    current_user: UserResponse = Depends(get_current_user),
):
    """Retorna as mensagens e tarefas recentes das equipes do usuário autenticado."""
    if db is None:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Banco de dados não conectado.",
        )

    teams = await db.team.find_many(
        where={
            "OR": [
                {"ownerId": current_user.id},
                {"members": {"some": {"id": current_user.id}}},
            ]
        },
        include={"project": True},
    )
    team_ids = [team.id for team in teams]
    project_ids = list(
        {
            team.projectId
            for team in teams
            if getattr(team, "projectId", None)
        }
    )

    events: list[tuple[datetime, dict]] = []

    if team_ids:
        messages = await db.teammessage.find_many(
            where={"teamId": {"in": team_ids}},
            include={"team": True, "user": True},
            order={"createdAt": "desc"},
            take=20,
        )
        for message in messages:
            sender = getattr(message, "user", None)
            team = getattr(message, "team", None)
            first_name = getattr(sender, "firstName", "") or ""
            last_name = getattr(sender, "lastName", "") or ""
            sender_name = f"{first_name} {last_name}".strip() or "Membro da equipe"
            occurred_at = message.createdAt
            events.append(
                (
                    occurred_at,
                    {
                        "id": f"message-{message.id}",
                        "kind": "message",
                        "occurred_at": occurred_at.isoformat(),
                        "actor_name": sender_name,
                        "team_name": getattr(team, "name", None),
                        "content": message.content,
                        "project_name": None,
                        "task_title": None,
                        "status": None,
                        "action": None,
                        "href": f"/equipes/{message.teamId}/chat",
                    },
                )
            )

    if project_ids:
        project_names = {
            project.id: project.name
            for project in await db.project.find_many(
                where={"id": {"in": project_ids}}
            )
        }
        task_activities = await db.taskactivity.find_many(
            where={"projectId": {"in": project_ids}},
            include={"actor": True},
            order={"createdAt": "desc"},
            take=20,
        )
        for act in task_activities:
            actor = getattr(act, "actor", None)
            actor_name = None
            actor_avatar_url = None
            if actor is not None:
                first = getattr(actor, "firstName", None) or ""
                last = getattr(actor, "lastName", None) or ""
                actor_name = f"{first} {last}".strip() or getattr(actor, "email", None)
                actor_avatar_url = getattr(actor, "avatarUrl", None) or getattr(actor, "defaultAvatar", None)
            events.append(
                (
                    act.createdAt,
                    {
                        "id": f"task-act-{act.id}",
                        "kind": "task",
                        "occurred_at": act.createdAt.isoformat(),
                        "actor_name": actor_name,
                        "actor_avatar_url": actor_avatar_url,
                        "team_name": None,
                        "content": None,
                        "project_name": project_names.get(act.projectId),
                        "task_title": act.taskTitle,
                        "status": act.status,
                        "action": act.action,
                        "href": f"/projetos/{act.projectId}",
                    },
                )
            )

    events.sort(key=lambda event: event[0], reverse=True)
    return {"activities": [activity for _, activity in events[:8]]}

@router.get("/me/dashboard")
async def get_current_user_dashboard(
    current_user: UserResponse = Depends(get_current_user),
):
    """Calcula indicadores reais dos projetos e equipes do usuário autenticado."""
    if db is None:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Banco de dados não conectado.",
        )

    teams = await db.team.find_many(
        where={
            "OR": [
                {"ownerId": current_user.id},
                {"members": {"some": {"id": current_user.id}}},
            ]
        },
    )
    project_ids = list(
        {team.projectId for team in teams if getattr(team, "projectId", None)}
    )

    kanban_ids = []
    if project_ids:
        kanbans = await db.kanbans.find_many(
            where={"project_id": {"in": project_ids}},
        )
        kanban_ids = [kanban.id for kanban in kanbans]

    task_count = 0
    completed_task_count = 0
    in_progress_task_count = 0
    if kanban_ids:
        task_filter = {"kanban_id": {"in": kanban_ids}}
        (
            task_count,
            completed_task_count,
            in_progress_task_count,
        ) = await asyncio.gather(
            db.task.count(where=task_filter),
            db.task.count(where={**task_filter, "status": "done"}),
            db.task.count(where={**task_filter, "status": "in_progress"}),
        )

    completion_rate = (
        round(completed_task_count / task_count * 100, 1)
        if task_count
        else None
    )

    return {
        "project_count": len(project_ids),
        "team_count": len(teams),
        "task_count": task_count,
        "completed_task_count": completed_task_count,
        "in_progress_task_count": in_progress_task_count,
        "completion_rate": completion_rate,
    }

@router.get("/{user_id}/tasks")
async def get_user_tasks(user_id: str):
    """
    Retorna as tarefas atribuídas ao usuário.
    """
    if db is None:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Banco de dados não conectado."
        )
        
    tasks = await db.task.find_many(
        where={"assigneeId": user_id},
        order={"updatedAt": "desc"},
        include={"assignee": True}
    )
    
    result = []
    if tasks:
        for t in tasks:
            result.append({
                "id": t.id,
                "kanban_id": t.kanban_id,
                "title": t.title,
                "description": t.description,
                "status": t.status,
                "priority": t.priority,
                "due_date": str(t.due_date) if t.due_date else None,
                "assignee_id": t.assigneeId,
                "assignee": {
                    "id": t.assignee.id,
                    "email": t.assignee.email,
                    "first_name": t.assignee.firstName,
                    "last_name": t.assignee.lastName,
                    "full_name": f"{t.assignee.firstName} {t.assignee.lastName}".strip(),
                    "avatar_url": t.assignee.avatarUrl or t.assignee.defaultAvatar
                } if t.assignee else None,
                "created_at": str(t.createdAt) if t.createdAt else None,
                "updated_at": str(t.updatedAt) if t.updatedAt else None
            })
    return result

