import unittest
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.routes import users
from app.schemas.auth import UserResponse


class UserActivityTests(unittest.TestCase):
    def setUp(self):
        app = FastAPI()
        app.include_router(users.router)
        app.dependency_overrides[users.get_current_user] = lambda: UserResponse(
            id="user-id",
            email="user@example.com",
        )
        self.client = TestClient(app)

    def test_returns_recent_team_messages_and_project_tasks(self):
        now = datetime.now(timezone.utc)
        team = SimpleNamespace(
            id="team-id",
            projectId="project-id",
            project=SimpleNamespace(name="Project"),
        )
        message = SimpleNamespace(
            id="message-id",
            teamId="team-id",
            createdAt=now - timedelta(minutes=10),
            content="Mensagem real do grupo",
            user=SimpleNamespace(firstName="Ana", lastName="Silva"),
            team=SimpleNamespace(name="Equipe"),
        )
        kanban = SimpleNamespace(
            id="kanban-id",
            project_id="project-id",
            projects=SimpleNamespace(name="Project"),
        )
        task = SimpleNamespace(
            id="task-id",
            kanban_id="kanban-id",
            title="Tarefa real",
            status="done",
            createdAt=now - timedelta(hours=2),
            updatedAt=now - timedelta(minutes=5),
        )
        database = SimpleNamespace(
            team=SimpleNamespace(find_many=AsyncMock(return_value=[team])),
            teammessage=SimpleNamespace(find_many=AsyncMock(return_value=[message])),
            kanbans=SimpleNamespace(find_many=AsyncMock(return_value=[kanban])),
            task=SimpleNamespace(find_many=AsyncMock(return_value=[task])),
        )

        with patch.object(users, "db", database):
            response = self.client.get("/api/users/me/activity")

        self.assertEqual(response.status_code, 200)
        activities = response.json()["activities"]
        self.assertEqual([activity["kind"] for activity in activities], ["task", "message"])
        self.assertEqual(activities[0]["task_title"], "Tarefa real")
        self.assertEqual(activities[0]["action"], "updated")
        self.assertEqual(activities[0]["project_name"], "Project")
        self.assertEqual(activities[1]["actor_name"], "Ana Silva")
        self.assertEqual(activities[1]["content"], "Mensagem real do grupo")

    def test_returns_empty_list_when_user_has_no_team_activity(self):
        database = SimpleNamespace(
            team=SimpleNamespace(find_many=AsyncMock(return_value=[])),
            teammessage=SimpleNamespace(find_many=AsyncMock()),
            kanbans=SimpleNamespace(find_many=AsyncMock()),
            task=SimpleNamespace(find_many=AsyncMock()),
        )

        with patch.object(users, "db", database):
            response = self.client.get("/api/users/me/activity")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {"activities": []})
        database.teammessage.find_many.assert_not_awaited()
        database.kanbans.find_many.assert_not_awaited()
        database.task.find_many.assert_not_awaited()


if __name__ == "__main__":
    unittest.main()
