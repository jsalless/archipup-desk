import asyncio
import unittest
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock, patch

from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.routes import auth, users
from app.schemas.auth import UserResponse


class AuthMetadataTests(unittest.TestCase):
    def test_login_call_uses_and_closes_an_isolated_auth_client(self):
        client = SimpleNamespace(auth=SimpleNamespace(close=Mock()))

        with patch.object(auth, "create_supabase_auth_client", return_value=client):
            result = asyncio.run(
                auth._execute_login_call(lambda supplied_client: supplied_client is client)
            )

        self.assertTrue(result)
        client.auth.close.assert_called_once_with()

    def test_neutralizes_embedded_images_but_keeps_normal_avatar_urls(self):
        metadata = {
            "avatar_url": "data:image/jpeg;base64,encoded-image",
            "picture": "https://example.com/avatar.png",
            "default_avatar": "/Avatar1.svg",
            "profile": {
                "photo": "data:image/png;base64,nested-image",
                "display_name": "Ana",
            },
        }

        sanitized = auth.sanitize_user_metadata(metadata)

        self.assertIsNone(sanitized["avatar_url"])
        self.assertEqual(sanitized["picture"], "https://example.com/avatar.png")
        self.assertEqual(sanitized["default_avatar"], "/Avatar1.svg")
        self.assertEqual(
            sanitized["profile"],
            {"photo": None, "display_name": "Ana"},
        )
        self.assertIn("avatar_url", metadata)

    def test_login_cleans_old_image_metadata_and_returns_a_fresh_token(self):
        def login_result(token, metadata):
            return SimpleNamespace(
                session=SimpleNamespace(
                    access_token=token,
                    refresh_token=f"refresh-{token}",
                ),
                user=SimpleNamespace(
                    id="user-id",
                    email="user@example.com",
                    user_metadata=metadata,
                    app_metadata={"role": "cliente"},
                ),
            )

        old_metadata = {
            "first_name": "Ana",
            "avatar_url": "data:image/jpeg;base64,encoded-image",
            "default_avatar": "/Avatar1.svg",
            "custom_profile": {
                "picture": "data:image/png;base64,nested-image",
            },
        }
        clean_metadata = {
            "first_name": "Ana",
            "avatar_url": None,
            "default_avatar": "/Avatar1.svg",
            "custom_profile": {"picture": None},
        }
        login_call = AsyncMock(
            side_effect=[
                login_result("old-token", old_metadata),
                login_result("fresh-token", clean_metadata),
            ]
        )
        admin_updates = []
        admin_client = SimpleNamespace(
            auth=SimpleNamespace(
                admin=SimpleNamespace(
                    update_user_by_id=lambda user_id, attributes: admin_updates.append(
                        (user_id, attributes)
                    )
                )
            )
        )

        async def execute_admin_call(callback):
            return callback(admin_client)

        database = SimpleNamespace(
            user=SimpleNamespace(
                find_unique=AsyncMock(
                    return_value=SimpleNamespace(
                        avatarUrl="data:image/jpeg;base64,stored-image",
                        defaultAvatar="/Avatar1.svg",
                    )
                )
            )
        )
        app = FastAPI()
        app.include_router(auth.router)

        with (
            patch.object(auth, "_execute_login_call", login_call),
            patch.object(auth, "_execute_admin_call", execute_admin_call),
            patch.object(auth, "db", database),
        ):
            response = TestClient(app).post(
                "/api/auth/login",
                json={"email": "user@example.com", "password": "password123"},
            )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["access_token"], "fresh-token")
        self.assertEqual(response.json()["user"]["avatar_url"], "data:image/jpeg;base64,stored-image")
        self.assertIsNone(response.json()["user"]["user_metadata"]["avatar_url"])
        self.assertEqual(login_call.await_count, 2)
        self.assertEqual(admin_updates[0][0], "user-id")
        self.assertIsNone(admin_updates[0][1]["user_metadata"]["avatar_url"])

    def test_profile_update_keeps_data_image_out_of_auth_metadata(self):
        image_data = "data:image/jpeg;base64,encoded-image"
        auth_user = SimpleNamespace(
            id="user-id",
            user_metadata={
                "first_name": "Ana",
                "avatar_url": "data:image/jpeg;base64,old-image",
                "default_avatar": "/Avatar1.svg",
            },
        )
        admin_updates = []
        admin_client = SimpleNamespace(
            auth=SimpleNamespace(
                admin=SimpleNamespace(
                    get_user_by_id=lambda user_id: SimpleNamespace(user=auth_user),
                    update_user_by_id=lambda user_id, attributes: admin_updates.append(
                        (user_id, attributes)
                    ),
                )
            )
        )
        database = SimpleNamespace(user=SimpleNamespace(update=AsyncMock()))
        app = FastAPI()
        app.include_router(users.router)

        with (
            patch.object(users, "get_supabase_admin_client", return_value=admin_client),
            patch.object(users, "db", database),
            patch.object(
                users,
                "get_user_by_id",
                AsyncMock(
                    return_value=UserResponse(
                        id="user-id",
                        email="user@example.com",
                        avatar_url=image_data,
                        user_metadata={"first_name": "Ana"},
                    )
                ),
            ),
        ):
            response = TestClient(app).patch(
                "/api/users/user-id",
                json={"avatar_url": image_data},
            )

        self.assertEqual(response.status_code, 200)
        self.assertIsNone(admin_updates[0][1]["user_metadata"]["avatar_url"])
        database.user.update.assert_awaited_once()
        self.assertEqual(
            database.user.update.await_args.kwargs["data"]["avatarUrl"],
            image_data,
        )


if __name__ == "__main__":
    unittest.main()
