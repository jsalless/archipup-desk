import unittest
from datetime import datetime, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.routes import projects
from app.routes.auth import get_current_user
from app.schemas.auth import UserResponse


class ProjectTaskCreationTests(unittest.TestCase):
    def setUp(self):
        app = FastAPI()
        app.include_router(projects.router)
        app.dependency_overrides[get_current_user] = lambda: UserResponse(
            id="current-user",
            email="current@example.com",
        )
        self.client = TestClient(app)
        owner = SimpleNamespace(
            id="current-user",
            email="current@example.com",
            firstName="Project",
            lastName="Owner",
            avatarUrl="/owner.svg",
            defaultAvatar=None,
            role="manager",
        )
        member = SimpleNamespace(
            id="member-id",
            email="member@example.com",
            firstName="Team",
            lastName="Member",
            avatarUrl="/member.svg",
            defaultAvatar=None,
            role="cliente",
        )
        assignee = SimpleNamespace(
            id="member-id",
            email="member@example.com",
            firstName="Team",
            lastName="Member",
            avatarUrl="/member.svg",
            defaultAvatar=None,
        )
        self.task = SimpleNamespace(
            id="task-id",
            kanban_id="kanban-id",
            title="Review level",
            description=None,
            status="review",
            priority="high",
            due_date=None,
            assigneeId="member-id",
            assignee=assignee,
            createdAt=datetime(2026, 1, 1, tzinfo=timezone.utc),
            updatedAt=datetime(2026, 1, 1, tzinfo=timezone.utc),
        )
        self.database = SimpleNamespace(
            project=SimpleNamespace(
                find_unique=AsyncMock(return_value=SimpleNamespace(id="project-id"))
            ),
            team=SimpleNamespace(
                find_many=AsyncMock(
                    return_value=[
                        SimpleNamespace(owner=owner, members=[member], name="Team")
                    ]
                )
            ),
            kanbans=SimpleNamespace(
                find_unique=AsyncMock(return_value=None),
                create=AsyncMock(return_value=SimpleNamespace(id="kanban-id")),
            ),
            task=SimpleNamespace(create=AsyncMock(return_value=self.task)),
        )
        self.db_patch = patch.object(projects, "db", self.database)
        self.db_patch.start()
        self.addCleanup(self.db_patch.stop)

    def test_creates_task_in_requested_column_with_team_assignee(self):
        response = self.client.post(
            "/api/projects/project-id/tasks",
            json={
                "title": "Review level",
                "status": "review",
                "priority": "high",
                "assignee_id": "member-id",
            },
        )

        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.json()["status"], "review")
        self.assertEqual(response.json()["assignee_id"], "member-id")
        self.assertEqual(response.json()["assignee"]["avatar_url"], "/member.svg")
        task_data = self.database.task.create.await_args.kwargs["data"]
        self.assertEqual(task_data["status"], "review")
        self.assertEqual(task_data["assigneeId"], "member-id")
        self.database.kanbans.create.assert_awaited_once()

    def test_rejects_assignee_outside_project_teams(self):
        self.database.team.find_many.return_value = [
            SimpleNamespace(
                owner=SimpleNamespace(id="current-user"),
                members=[],
            )
        ]

        response = self.client.post(
            "/api/projects/project-id/tasks",
            json={
                "title": "Review level",
                "status": "review",
                "assignee_id": "unrelated-user",
            },
        )

        self.assertEqual(response.status_code, 422)
        self.database.kanbans.find_unique.assert_not_awaited()
        self.database.task.create.assert_not_awaited()

    def test_rejects_task_creation_for_users_outside_project_teams(self):
        self.database.team.find_many.return_value = [
            SimpleNamespace(owner=SimpleNamespace(id="other-user"), members=[])
        ]

        response = self.client.post(
            "/api/projects/project-id/tasks",
            json={"title": "Restricted task"},
        )

        self.assertEqual(response.status_code, 403)
        self.database.kanbans.find_unique.assert_not_awaited()
        self.database.task.create.assert_not_awaited()

    def test_lists_team_owners_and_members_with_their_avatars(self):
        response = self.client.get("/api/projects/project-id/users")

        self.assertEqual(response.status_code, 200)
        users_by_id = {user["id"]: user for user in response.json()}
        self.assertEqual(users_by_id["current-user"]["avatar_url"], "/owner.svg")
        self.assertEqual(users_by_id["member-id"]["avatar_url"], "/member.svg")
        self.assertEqual(users_by_id["member-id"]["team_name"], "Team")


if __name__ == "__main__":
    unittest.main()
