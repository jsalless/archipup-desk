import unittest
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.routes import operational


class OperationalAnalyticsTests(unittest.TestCase):
    def setUp(self):
        app = FastAPI()
        app.include_router(operational.router)
        self.client = TestClient(app)

    def test_extracts_daily_metric_points(self):
        result = operational._extract_metric_points(
            {
                "values": [
                    {
                        "dataPoints": [
                            {"time": "2026-12-01T00:00:00Z", "value": 150},
                            {"time": "2026-12-02T00:00:00Z", "value": 175.5},
                        ]
                    }
                ]
            },
            "DailyRevenue",
        )

        self.assertEqual(
            result,
            {"2026-12-01": 150.0, "2026-12-02": 175.5},
        )

    def test_rejects_invalid_universe_mapping(self):
        with self.assertRaises(operational.HTTPException) as error:
            operational._parse_project_universe_map('{"Projeto":"not-an-id"}')

        self.assertEqual(error.exception.status_code, 500)

    def test_reports_missing_roblox_api_key(self):
        with (
            patch.object(operational, "ROBLOX_API_KEY", ""),
            patch.object(
                operational,
                "_validate_supabase_token",
                new=AsyncMock(),
            ),
        ):
            response = self.client.get(
                "/api/operacional/metrics",
                params={
                    "project_id": "project-id",
                    "start_date": "2026-12-01",
                    "end_date": "2026-12-02",
                },
                headers={"Authorization": "Bearer test-token"},
            )

        self.assertEqual(response.status_code, 503)
        self.assertIn("ROBLOX_API_KEY", response.json()["detail"])

    def test_requires_an_authorization_header(self):
        response = self.client.get(
            "/api/operacional/metrics",
            params={
                "project_id": "project-id",
                "start_date": "2026-12-01",
                "end_date": "2026-12-02",
            },
        )

        self.assertEqual(response.status_code, 401)

    def test_returns_daily_revenue_and_active_players(self):
        project = SimpleNamespace(id="project-id", name="Bonk a Critter")
        database = SimpleNamespace(
            project=SimpleNamespace(
                find_unique=AsyncMock(return_value=project),
            )
        )

        async def query_metric(_client, _universe_id, metric, _start_date, _end_date):
            if metric == "DailyRevenue":
                return {"2026-12-01": 25.0, "2026-12-02": 35.0}
            return {"2026-12-01": 100.0, "2026-12-02": 120.0}

        with (
            patch.object(operational, "db", database),
            patch.object(operational, "ROBLOX_API_KEY", "test-api-key"),
            patch.object(
                operational,
                "ROBLOX_PROJECT_UNIVERSES_JSON",
                '{"Bonk a Critter":"10780238373"}',
            ),
            patch.object(
                operational,
                "_validate_supabase_token",
                new=AsyncMock(),
            ),
            patch.object(
                operational,
                "_query_roblox_metric",
                new=AsyncMock(side_effect=query_metric),
            ),
        ):
            response = self.client.get(
                "/api/operacional/metrics",
                params={
                    "project_id": "project-id",
                    "start_date": "2026-12-01",
                    "end_date": "2026-12-02",
                },
                headers={"Authorization": "Bearer test-token"},
            )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["summary"]["revenue_robux_total"], 60.0)
        self.assertEqual(
            response.json()["summary"]["average_daily_active_users"],
            110.0,
        )
        self.assertEqual(len(response.json()["series"]), 2)


if __name__ == "__main__":
    unittest.main()
