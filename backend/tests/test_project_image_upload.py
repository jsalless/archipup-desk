import unittest
from types import SimpleNamespace
from unittest.mock import patch

from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.routes import projects


class FakeBucket:
    def __init__(self):
        self.uploaded_path = None
        self.removed_paths = None

    def upload(self, path, content, file_options):
        self.uploaded_path = path

    def remove(self, paths):
        self.removed_paths = paths

    def get_public_url(self, path):
        return f"https://example.supabase.co/storage/v1/object/public/project-cover-images/{path}"


class FakeStorage:
    def __init__(self):
        self.bucket = FakeBucket()
        self.created_bucket = None

    def list_buckets(self):
        return []

    def create_bucket(self, bucket_id, options):
        self.created_bucket = (bucket_id, options)

    def from_(self, bucket_id):
        return self.bucket


class FakeProjects:
    def __init__(self):
        self.project = SimpleNamespace(
            id="project-id",
            name="Projeto teste",
            description=None,
            imageUrl=None,
            createdAt=None,
            teams=[],
        )
        self.deleted_project_id = None

    async def create(self, data):
        return SimpleNamespace(
            id="project-id",
            name=data["name"],
            description=data["description"],
            imageUrl=data["imageUrl"],
            createdAt=None,
        )

    async def find_unique(self, where, **kwargs):
        return self.project if where["id"] == self.project.id else None

    async def update(self, where, data, include):
        self.project.name = data["name"]
        self.project.description = data["description"]
        if "imageUrl" in data:
            self.project.imageUrl = data["imageUrl"]
        return self.project

    async def delete(self, where):
        self.deleted_project_id = where["id"]
        return self.project


class ProjectImageUploadTests(unittest.TestCase):
    def setUp(self):
        self.app = FastAPI()
        self.app.include_router(projects.router)
        self.client = TestClient(self.app)
        self.storage = FakeStorage()
        self.database = SimpleNamespace(project=FakeProjects())
        self.db_patch = patch.object(projects, "db", self.database)
        self.client_patch = patch.object(
            projects,
            "get_supabase_admin_client",
            return_value=SimpleNamespace(storage=self.storage),
        )
        self.db_patch.start()
        self.client_patch.start()
        self.addCleanup(self.db_patch.stop)
        self.addCleanup(self.client_patch.stop)

    def test_creates_project_with_public_image_url(self):
        response = self.client.post(
            "/api/projects/with-image",
            data={"name": "Projeto teste"},
            files={"image": ("cover.png", b"\x89PNG\r\n\x1a\nimage-data", "image/png")},
        )

        self.assertEqual(response.status_code, 201)
        self.assertTrue(response.json()["image_url"].startswith("https://example.supabase.co/"))
        self.assertEqual(self.storage.created_bucket[0], projects.PROJECT_IMAGES_BUCKET)
        self.assertTrue(self.storage.created_bucket[1]["public"])
        self.assertTrue(self.storage.bucket.uploaded_path.endswith(".png"))

    def test_rejects_non_image_upload(self):
        response = self.client.post(
            "/api/projects/with-image",
            data={"name": "Projeto teste"},
            files={"image": ("cover.txt", b"not an image", "text/plain")},
        )

        self.assertEqual(response.status_code, 415)
        self.assertIsNone(self.storage.created_bucket)

    def test_rejects_image_over_size_limit(self):
        response = self.client.post(
            "/api/projects/with-image",
            data={"name": "Projeto teste"},
            files={
                "image": (
                    "cover.png",
                    b"\x89PNG\r\n\x1a\n" + b"x" * projects.MAX_PROJECT_IMAGE_SIZE,
                    "image/png",
                )
            },
        )

        self.assertEqual(response.status_code, 413)
        self.assertIsNone(self.storage.created_bucket)

    def test_updates_project_name_and_description(self):
        response = self.client.patch(
            "/api/projects/project-id",
            json={"name": "Projeto atualizado", "description": "Nova descrição"},
        )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["name"], "Projeto atualizado")
        self.assertEqual(response.json()["description"], "Nova descrição")

    def test_updates_project_image_and_removes_previous_storage_object(self):
        self.database.project.project.imageUrl = (
            "https://example.supabase.co/storage/v1/object/public/"
            "project-cover-images/projects/old-cover.png"
        )

        with patch.object(projects, "SUPABASE_URL", "https://example.supabase.co"):
            response = self.client.patch(
                "/api/projects/project-id/with-image",
                data={
                    "name": "Projeto teste",
                    "description": "Descrição atualizada",
                    "remove_image": "false",
                },
                files={"image": ("new-cover.png", b"\x89PNG\r\n\x1a\nimage-data", "image/png")},
            )

        self.assertEqual(response.status_code, 200)
        self.assertIn(self.storage.bucket.uploaded_path, response.json()["image_url"])
        self.assertEqual(self.storage.bucket.removed_paths, ["projects/old-cover.png"])

    def test_removes_project_image_when_requested(self):
        self.database.project.project.imageUrl = (
            "https://example.supabase.co/storage/v1/object/public/"
            "project-cover-images/projects/old-cover.png"
        )

        with patch.object(projects, "SUPABASE_URL", "https://example.supabase.co"):
            response = self.client.patch(
                "/api/projects/project-id/with-image",
                data={
                    "name": "Projeto teste",
                    "description": "",
                    "remove_image": "true",
                },
            )

        self.assertEqual(response.status_code, 200)
        self.assertIsNone(response.json()["image_url"])
        self.assertEqual(self.storage.bucket.removed_paths, ["projects/old-cover.png"])

    def test_delete_requires_exact_project_name(self):
        response = self.client.request(
            "DELETE",
            "/api/projects/project-id",
            json={"confirm_name": "Nome incorreto"},
        )

        self.assertEqual(response.status_code, 400)
        self.assertIsNone(self.database.project.deleted_project_id)

    def test_delete_removes_matching_project_image(self):
        self.database.project.project.imageUrl = (
            "https://example.supabase.co/storage/v1/object/public/"
            "project-cover-images/projects/cover.png"
        )

        with patch.object(projects, "SUPABASE_URL", "https://example.supabase.co"):
            response = self.client.request(
                "DELETE",
                "/api/projects/project-id",
                json={"confirm_name": "Projeto teste"},
            )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(self.database.project.deleted_project_id, "project-id")
        self.assertEqual(self.storage.bucket.removed_paths, ["projects/cover.png"])


if __name__ == "__main__":
    unittest.main()
