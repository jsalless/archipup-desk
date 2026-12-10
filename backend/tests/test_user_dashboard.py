import unittest
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

from fastapi import FastAPI
from fastapi.testclient import TestClient

from app import main
from app.routes import users
from app.routes.auth import get_current_user
from app.schemas.auth import UserResponse


class UserDashboardTests(unittest.TestCase):
    def setUp(self):
        app = FastAPI()
        app.include_router(users.router)
        app.dependency_overrides[users.get_current_user] = lambda: UserResponse(
            id="current-user",
            email="user@example.com",
        )
        self.client = TestClient(app)

    def test_returns_metrics_from_projects_tasks_and_team_members(self):
        teams = [
            SimpleNamespace(
                projectId="project-one",
                ownerId="owner-one",
            ),
            SimpleNamespace(
                projectId="project-one",
                ownerId="owner-two",
            ),
            SimpleNamespace(
                projectId="project-two",
                ownerId="owner-three",
            ),
        ]

        async def count_tasks(where):
            status_filter = where.get("status")
            return {
                None: 5,
                "done": 2,
                "in_progress": 1,
            }[status_filter]

        database = SimpleNamespace(
            team=SimpleNamespace(find_many=AsyncMock(return_value=teams)),
            kanbans=SimpleNamespace(
                find_many=AsyncMock(
                    return_value=[
                        SimpleNamespace(id="kanban-one"),
                        SimpleNamespace(id="kanban-two"),
                    ]
                )
            ),
            task=SimpleNamespace(count=AsyncMock(side_effect=count_tasks)),
        )

        with patch.object(users, "db", database):
            response = self.client.get("/api/users/me/dashboard")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            response.json(),
            {
                "project_count": 2,
                "team_count": 3,
                "task_count": 5,
                "completed_task_count": 2,
                "in_progress_task_count": 1,
                "completion_rate": 40.0,
            },
        )
        database.task.count.assert_awaited()
        team_query = database.team.find_many.await_args.kwargs
        self.assertNotIn("select", team_query)
        self.assertNotIn("include", team_query)
        kanban_query = database.kanbans.find_many.await_args.kwargs
        self.assertNotIn("select", kanban_query)

    def test_returns_zero_metrics_without_teams_or_tasks(self):
        database = SimpleNamespace(
            team=SimpleNamespace(find_many=AsyncMock(return_value=[])),
            kanbans=SimpleNamespace(find_many=AsyncMock()),
            task=SimpleNamespace(count=AsyncMock()),
        )

        with patch.object(users, "db", database):
            response = self.client.get("/api/users/me/dashboard")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            response.json(),
            {
                "project_count": 0,
                "team_count": 0,
                "task_count": 0,
                "completed_task_count": 0,
                "in_progress_task_count": 0,
                "completion_rate": None,
            },
        )
        database.kanbans.find_many.assert_not_awaited()
        database.task.count.assert_not_awaited()

    def test_cors_headers_are_present_on_unhandled_errors(self):
        async def fail_dependency():
            raise RuntimeError("simulated internal error")

        fastapi_app = main.app.app
        fastapi_app.dependency_overrides[get_current_user] = fail_dependency
        try:
            with patch.object(main, "ensure_prisma_connected", new=AsyncMock()):
                response = TestClient(
                    main.app,
                    raise_server_exceptions=False,
                ).get(
                    "/api/users/me/dashboard",
                    headers={"Origin": "http://localhost:3000"},
                )
        finally:
            fastapi_app.dependency_overrides.pop(get_current_user, None)

        self.assertEqual(response.status_code, 500)
        self.assertEqual(
            response.headers.get("access-control-allow-origin"),
            "http://localhost:3000",
        )


if __name__ == "__main__":
    unittest.main()
