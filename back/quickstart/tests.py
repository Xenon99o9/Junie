import io
import os
import tempfile
from unittest.mock import patch
from asgiref.sync import async_to_sync, sync_to_async
from channels.testing import WebsocketCommunicator
from django.conf import settings
from django.contrib.auth.models import User
from django.core.cache import cache
from django.core.exceptions import ImproperlyConfigured
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TransactionTestCase, override_settings
from django.urls import reverse
from PIL import Image
from rest_framework import status
from rest_framework.test import APITestCase

from back.asgi import application as asgi_application
from back.settings import _DEFAULT_INSECURE_SECRET_KEY, resolve_secret_key
from .hashers import CustomSHA256Hasher
from .models import Card, Friendship, Project, ProjectCollaborator, Wire


class AuthTests(APITestCase):
    def setUp(self):
        self.register_url = reverse("register")
        self.login_url = reverse("login")
        self.refresh_url = reverse("token_refresh")
        self.valid_password = "StrongPassword!2026"

    def test_custom_sha256_hasher_roundtrip(self):
        hasher = CustomSHA256Hasher()
        salt = hasher.salt()
        encoded = hasher.encode(self.valid_password, salt)
        self.assertTrue(encoded.startswith("custom_sha256$"))
        self.assertTrue(hasher.verify(self.valid_password, encoded))
        self.assertFalse(hasher.verify("WrongPassword!2026", encoded))

    def test_register_success_and_normalizes_email(self):
        response = self.client.post(
            self.register_url,
            {
                "username": "alice",
                "email": "  Alice@Example.COM ",
                "password": self.valid_password,
            },
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        user = User.objects.get(username="alice")
        self.assertEqual(user.email, "alice@example.com")
        self.assertTrue(user.check_password(self.valid_password))

    def test_register_rejects_duplicate_email_case_insensitive(self):
        User.objects.create_user(
            username="alice",
            email="alice@example.com",
            password=self.valid_password,
        )
        response = self.client.post(
            self.register_url,
            {
                "username": "alice2",
                "email": "ALICE@example.com",
                "password": self.valid_password,
            },
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("email", response.data)

    def test_register_requires_email(self):
        response = self.client.post(
            self.register_url,
            {
                "username": "bob",
                "email": "",
                "password": self.valid_password,
            },
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("email", response.data)

    def test_login_with_username_and_email_and_refresh(self):
        User.objects.create_user(
            username="charlie",
            email="charlie@example.com",
            password=self.valid_password,
        )

        res_username = self.client.post(
            self.login_url,
            {"username": "charlie", "password": self.valid_password},
            format="json",
        )
        self.assertEqual(res_username.status_code, status.HTTP_200_OK)
        self.assertIn("access", res_username.data)
        self.assertIn("refresh", res_username.data)

        res_email = self.client.post(
            self.login_url,
            {"username": "CHARLIE@example.com", "password": self.valid_password},
            format="json",
        )
        self.assertEqual(res_email.status_code, status.HTTP_200_OK)
        self.assertIn("access", res_email.data)

        res_refresh = self.client.post(
            self.refresh_url,
            {"refresh": res_email.data["refresh"]},
            format="json",
        )
        self.assertEqual(res_refresh.status_code, status.HTTP_200_OK)
        self.assertIn("access", res_refresh.data)

    def test_login_with_wrong_password_fails(self):
        User.objects.create_user(
            username="dave",
            email="dave@example.com",
            password=self.valid_password,
        )
        response = self.client.post(
            self.login_url,
            {"username": "dave@example.com", "password": "wrong-password"},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_401_UNAUTHORIZED)


class ProjectAndCanvasTests(APITestCase):
    def setUp(self):
        self.user_a = User.objects.create_user(
            username="alice", email="alice@example.com", password="StrongPassword!2026"
        )
        self.user_b = User.objects.create_user(
            username="bob", email="bob@example.com", password="StrongPassword!2026"
        )
        self.project_a = Project.objects.create(owner=self.user_a, title="Projet A")
        self.project_b = Project.objects.create(owner=self.user_b, title="Projet B")

    def test_projects_require_authentication(self):
        response = self.client.get("/api/projects/")
        self.assertEqual(response.status_code, status.HTTP_401_UNAUTHORIZED)

    def test_user_only_sees_and_manages_own_projects(self):
        self.client.force_authenticate(user=self.user_a)

        res_list = self.client.get("/api/projects/")
        self.assertEqual(res_list.status_code, status.HTTP_200_OK)
        self.assertEqual(len(res_list.data), 1)
        self.assertEqual(res_list.data[0]["title"], "Projet A")

        res_create = self.client.post(
            "/api/projects/", {"title": "Nouveau Projet"}, format="json"
        )
        self.assertEqual(res_create.status_code, status.HTTP_201_CREATED)
        self.assertEqual(res_create.data["owner"], self.user_a.id)

        res_other_delete = self.client.delete(f"/api/projects/{self.project_b.id}/")
        self.assertEqual(res_other_delete.status_code, status.HTTP_404_NOT_FOUND)

    def test_cards_and_wires_filtered_by_project_without_truncation(self):
        self.client.force_authenticate(user=self.user_a)
        for idx in range(12):
            Card.objects.create(
                project=self.project_a,
                text=f"Card {idx}",
                x=idx * 10,
                y=0,
                width=100,
                height=100,
                index=idx,
            )
        Card.objects.create(
            project=self.project_b,
            text="Other user card",
            x=0,
            y=0,
            width=100,
            height=100,
            index=1,
        )

        res_cards = self.client.get(f"/api/cards/?project={self.project_a.id}")
        self.assertEqual(res_cards.status_code, status.HTTP_200_OK)
        self.assertEqual(len(res_cards.data), 12)

        res_forbidden_create = self.client.post(
            "/api/cards/",
            {
                "project": self.project_b.id,
                "text": "Hack",
                "x": 0,
                "y": 0,
                "width": 100,
                "height": 100,
                "index": 1,
            },
            format="json",
        )
        self.assertEqual(res_forbidden_create.status_code, status.HTTP_400_BAD_REQUEST)

        wire = Wire.objects.create(
            project=self.project_a, fromId=1, fromSide="n", toId=2, toSide="s"
        )
        res_wires = self.client.get(f"/api/wires/?project={self.project_a.id}")
        self.assertEqual(res_wires.status_code, status.HTTP_200_OK)
        self.assertEqual([w["id"] for w in res_wires.data], [wire.id])


class AccountManagementTests(APITestCase):
    def setUp(self):
        self.password = "StrongPassword!2026"
        self.user = User.objects.create_user(
            username="alice", email="alice@example.com", password=self.password
        )
        self.other = User.objects.create_user(
            username="bob", email="bob@example.com", password=self.password
        )
        self.me_url = reverse("me")
        self.password_url = reverse("change_password")

    def test_me_retrieve_and_update_profile(self):
        self.client.force_authenticate(user=self.user)

        res_get = self.client.get(self.me_url)
        self.assertEqual(res_get.status_code, status.HTTP_200_OK)
        self.assertEqual(res_get.data["username"], "alice")

        res_patch = self.client.patch(
            self.me_url,
            {"username": "alice_updated", "email": "Alice.New@Example.com"},
            format="json",
        )
        self.assertEqual(res_patch.status_code, status.HTTP_200_OK)
        self.user.refresh_from_db()
        self.assertEqual(self.user.username, "alice_updated")
        self.assertEqual(self.user.email, "alice.new@example.com")

    def test_me_rejects_duplicate_email(self):
        self.client.force_authenticate(user=self.user)
        res = self.client.patch(
            self.me_url, {"email": "BOB@example.com"}, format="json"
        )
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("email", res.data)

    def test_change_password_and_delete_account(self):
        self.client.force_authenticate(user=self.user)

        res_bad = self.client.post(
            self.password_url,
            {"old_password": "wrong", "new_password": "NewStrongPassword!2026"},
            format="json",
        )
        self.assertEqual(res_bad.status_code, status.HTTP_400_BAD_REQUEST)

        res_ok = self.client.post(
            self.password_url,
            {"old_password": self.password, "new_password": "NewStrongPassword!2026"},
            format="json",
        )
        self.assertEqual(res_ok.status_code, status.HTTP_200_OK)
        self.user.refresh_from_db()
        self.assertTrue(self.user.check_password("NewStrongPassword!2026"))

        res_del = self.client.delete(self.me_url)
        self.assertEqual(res_del.status_code, status.HTTP_204_NO_CONTENT)
        self.assertFalse(User.objects.filter(pk=self.user.pk).exists())


class UserSearchTests(APITestCase):
    def setUp(self):
        self.alice = User.objects.create_user(
            username="alice_dev", email="alice@example.com", password="StrongPassword!2026"
        )
        self.bob = User.objects.create_user(
            username="bob_design", email="bob@example.com", password="StrongPassword!2026"
        )
        self.url = reverse("user_search")

    def test_user_search_requires_authentication(self):
        res = self.client.get(self.url)
        self.assertEqual(res.status_code, status.HTTP_401_UNAUTHORIZED)

    def test_user_search_returns_only_id_and_username(self):
        self.client.force_authenticate(user=self.alice)
        res = self.client.get(f"{self.url}?q=bob")
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        self.assertEqual(len(res.data), 1)
        self.assertEqual(set(res.data[0].keys()), {"id", "username"})
        self.assertEqual(res.data[0]["id"], self.bob.id)
        self.assertEqual(res.data[0]["username"], "bob_design")


class CardImageTypesTests(APITestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            username="alice", email="alice@example.com", password="StrongPassword!2026"
        )
        self.project = Project.objects.create(owner=self.user, title="Media Board")
        self.client.force_authenticate(user=self.user)

    def _make_png(self, name="test.png"):
        buf = io.BytesIO()
        Image.new("RGB", (10, 10), color="red").save(buf, format="PNG")
        return SimpleUploadedFile(name, buf.getvalue(), content_type="image/png")

    def test_create_image_and_image_text_cards_with_external_url(self):
        res_img = self.client.post(
            "/api/cards/",
            {
                "project": self.project.id,
                "card_type": "image",
                "image_url": "https://example.com/photo.png",
                "x": 0,
                "y": 0,
                "width": 200,
                "height": 180,
                "index": 10,
            },
            format="json",
        )
        self.assertEqual(res_img.status_code, status.HTTP_201_CREATED)
        self.assertEqual(res_img.data["card_type"], "image")
        self.assertEqual(res_img.data["image_url"], "https://example.com/photo.png")

        res_both = self.client.post(
            "/api/cards/",
            {
                "project": self.project.id,
                "card_type": "image_text",
                "text": "Caption",
                "image_url": "https://example.com/photo2.png",
                "x": 50,
                "y": 50,
                "width": 220,
                "height": 220,
                "index": 11,
            },
            format="json",
        )
        self.assertEqual(res_both.status_code, status.HTTP_201_CREATED)
        self.assertEqual(res_both.data["card_type"], "image_text")
        self.assertEqual(res_both.data["text"], "Caption")

    def test_upload_image_file_and_reject_oversized(self):
        with tempfile.TemporaryDirectory() as tmp_media:
            with override_settings(MEDIA_ROOT=tmp_media):
                card = Card.objects.create(
                    project=self.project,
                    card_type="image",
                    x=0,
                    y=0,
                    width=200,
                    height=180,
                    index=10,
                )
                res_ok = self.client.patch(
                    f"/api/cards/{card.id}/",
                    {"image": self._make_png()},
                    format="multipart",
                )
                self.assertEqual(res_ok.status_code, status.HTTP_200_OK)
                self.assertTrue(res_ok.data["image"])

                oversized = SimpleUploadedFile(
                    "huge.png",
                    b"\x89PNG\r\n\x1a\n" + b"0" * (5 * 1024 * 1024 + 10),
                    content_type="image/png",
                )
                res_big = self.client.patch(
                    f"/api/cards/{card.id}/",
                    {"image": oversized},
                    format="multipart",
                )
                self.assertEqual(res_big.status_code, status.HTTP_400_BAD_REQUEST)


class CustomizationTests(APITestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            username="alice", email="alice@example.com", password="StrongPassword!2026"
        )
        self.project = Project.objects.create(owner=self.user, title="Styled Board")
        self.client.force_authenticate(user=self.user)

    def test_project_card_wire_customization_persisted(self):
        res_proj = self.client.patch(
            f"/api/projects/{self.project.id}/",
            {
                "theme": "retro",
                "background_color": "#1e293b",
                "wire_color": "#f43f5e",
            },
            format="json",
        )
        self.assertEqual(res_proj.status_code, status.HTTP_200_OK)
        self.assertEqual(res_proj.data["theme"], "retro")
        self.assertEqual(res_proj.data["background_color"], "#1e293b")
        self.assertEqual(res_proj.data["wire_color"], "#f43f5e")

        res_card = self.client.post(
            "/api/cards/",
            {
                "project": self.project.id,
                "card_type": "sticker",
                "sticker_name": "rocket",
                "background_color": "#fde047",
                "text_color": "#0f172a",
                "font_family": "serif",
                "font_size": 24,
                "font_bold": True,
                "font_italic": True,
                "opacity": 0.8,
                "x": 10,
                "y": 20,
                "width": 100,
                "height": 100,
                "index": 10,
            },
            format="json",
        )
        self.assertEqual(res_card.status_code, status.HTTP_201_CREATED)
        self.assertEqual(res_card.data["card_type"], "sticker")
        self.assertEqual(res_card.data["sticker_name"], "rocket")
        self.assertEqual(res_card.data["font_size"], 24)
        self.assertTrue(res_card.data["font_bold"])

        res_bad_opacity = self.client.patch(
            f"/api/cards/{res_card.data['id']}/",
            {"opacity": 2.0},
            format="json",
        )
        self.assertEqual(res_bad_opacity.status_code, status.HTTP_400_BAD_REQUEST)

        card2 = Card.objects.create(
            project=self.project,
            text="Target card",
            x=200,
            y=10,
            width=120,
            height=100,
            index=2,
        )
        res_wire = self.client.post(
            "/api/wires/",
            {
                "project": self.project.id,
                "fromId": res_card.data["id"],
                "fromSide": "n",
                "toId": card2.id,
                "toSide": "s",
                "color": "#22c55e",
                "style": "dashed",
                "stroke_width": 5,
                "label": "Étape suivante",
                "arrow_mode": "both",
            },
            format="json",
        )
        self.assertEqual(res_wire.status_code, status.HTTP_201_CREATED)
        self.assertEqual(res_wire.data["color"], "#22c55e")
        self.assertEqual(res_wire.data["style"], "dashed")
        self.assertEqual(res_wire.data["stroke_width"], 5)
        self.assertEqual(res_wire.data["label"], "Étape suivante")
        self.assertEqual(res_wire.data["arrow_mode"], "both")

    def test_default_theme_is_junie_and_rich_card_styles_persist(self):
        self.assertEqual(self.project.theme, "junie")
        res = self.client.post(
            "/api/cards/",
            {
                "project": self.project.id,
                "card_type": "text",
                "text": "Styled",
                "border_color": "#6366f1",
                "border_width": 4,
                "border_radius": 20,
                "shadow": "xl",
                "text_align": "left",
                "font_underline": True,
                "x": 0,
                "y": 0,
                "width": 160,
                "height": 120,
                "index": 10,
            },
            format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_201_CREATED)
        self.assertEqual(res.data["border_radius"], 20)
        self.assertEqual(res.data["shadow"], "xl")
        self.assertEqual(res.data["text_align"], "left")
        self.assertTrue(res.data["font_underline"])


class OAuthQuickLoginTests(APITestCase):
    def test_oauth_providers_reflects_configuration(self):
        with override_settings(
            GOOGLE_OAUTH_CLIENT_ID="",
            GOOGLE_OAUTH_CLIENT_SECRET="",
            GITHUB_OAUTH_CLIENT_ID="gh-id",
            GITHUB_OAUTH_CLIENT_SECRET="gh-secret",
        ):
            res = self.client.get(reverse("oauth_providers"))
            self.assertEqual(res.status_code, status.HTTP_200_OK)
            self.assertFalse(res.data["google"]["enabled"])
            self.assertTrue(res.data["github"]["enabled"])
            self.assertEqual(res.data["github"]["client_id"], "gh-id")

    def test_oauth_returns_503_when_unconfigured(self):
        with override_settings(GOOGLE_OAUTH_CLIENT_ID="", GOOGLE_OAUTH_CLIENT_SECRET=""):
            res = self.client.post(
                reverse("oauth_google"),
                {"code": "dummy", "redirect_uri": "http://localhost:5173"},
                format="json",
            )
            self.assertEqual(res.status_code, status.HTTP_503_SERVICE_UNAVAILABLE)

    @patch("quickstart.views.exchange_google_code")
    def test_google_oauth_creates_and_relogs_user(self, mock_exchange):
        mock_exchange.return_value = ("oauth.user@example.com", "OAuth User")

        res_first = self.client.post(
            reverse("oauth_google"),
            {"code": "code-1", "redirect_uri": "http://localhost:5173"},
            format="json",
        )
        self.assertEqual(res_first.status_code, status.HTTP_200_OK)
        self.assertTrue(res_first.data["created"])
        self.assertIn("access", res_first.data)
        self.assertIn("refresh", res_first.data)

        res_second = self.client.post(
            reverse("oauth_google"),
            {"code": "code-2", "redirect_uri": "http://localhost:5173"},
            format="json",
        )
        self.assertEqual(res_second.status_code, status.HTTP_200_OK)
        self.assertFalse(res_second.data["created"])
        self.assertEqual(
            User.objects.filter(email="oauth.user@example.com").count(),
            1,
        )

    @patch("quickstart.views.exchange_github_code")
    def test_github_oauth_handles_username_collision(self, mock_exchange):
        User.objects.create_user(
            username="octocat", email="other@example.com", password="StrongPassword!2026"
        )
        mock_exchange.return_value = ("octo@github.com", "octocat")

        res = self.client.post(
            reverse("oauth_github"),
            {"code": "gh-code", "redirect_uri": "http://localhost:5173"},
            format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        self.assertTrue(res.data["created"])
        self.assertEqual(res.data["user"]["username"], "octocat_1")


class SharedProjectTests(APITestCase):
    def setUp(self):
        self.owner = User.objects.create_user(
            username="owner", email="owner@example.com", password="StrongPassword!2026"
        )
        self.visitor = User.objects.create_user(
            username="visitor", email="visitor@example.com", password="StrongPassword!2026"
        )
        self.project = Project.objects.create(
            owner=self.owner, title="Shared Board", theme="retro"
        )
        self.card1 = Card.objects.create(
            project=self.project, text="Original 1", x=0, y=0, width=100, height=100, index=10
        )
        self.card2 = Card.objects.create(
            project=self.project, text="Original 2", x=200, y=0, width=100, height=100, index=10
        )
        self.wire = Wire.objects.create(
            project=self.project,
            fromId=self.card1.id,
            fromSide="e",
            toId=self.card2.id,
            toSide="w",
        )

    def test_shared_project_readable_without_account(self):
        res = self.client.get(f"/api/shared/{self.project.share_token}/")
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        self.assertEqual(res.data["project"]["title"], "Shared Board")
        self.assertEqual(len(res.data["cards"]), 2)
        self.assertEqual(len(res.data["wires"]), 1)

    def test_shared_project_clone_preserves_original_and_applies_local_edits(self):
        res_anon = self.client.post(f"/api/shared/{self.project.share_token}/clone/")
        self.assertEqual(res_anon.status_code, status.HTTP_401_UNAUTHORIZED)

        self.client.force_authenticate(user=self.visitor)
        res_clone = self.client.post(
            f"/api/shared/{self.project.share_token}/clone/",
            {
                "title": "My Modified Copy",
                "cards": [
                    {
                        "id": -10,
                        "card_type": "text",
                        "text": "Modified locally",
                        "x": 50,
                        "y": 50,
                        "width": 120,
                        "height": 100,
                        "index": 10,
                    },
                    {
                        "id": -11,
                        "card_type": "text",
                        "text": "Second card",
                        "x": 250,
                        "y": 50,
                        "width": 120,
                        "height": 100,
                        "index": 10,
                    },
                ],
                "wires": [
                    {
                        "fromId": -10,
                        "fromSide": "e",
                        "toId": -11,
                        "toSide": "w",
                    }
                ],
            },
            format="json",
        )
        self.assertEqual(res_clone.status_code, status.HTTP_201_CREATED)
        self.assertEqual(res_clone.data["project"]["owner"], self.visitor.id)
        self.assertEqual(res_clone.data["project"]["title"], "My Modified Copy")
        self.assertEqual(len(res_clone.data["cards"]), 2)
        self.assertEqual(len(res_clone.data["wires"]), 1)
        new_ids = {c["id"] for c in res_clone.data["cards"]}
        self.assertIn(res_clone.data["wires"][0]["fromId"], new_ids)
        self.assertIn(res_clone.data["wires"][0]["toId"], new_ids)

        # Original project untouched
        self.card1.refresh_from_db()
        self.assertEqual(self.card1.text, "Original 1")


class CommunityAndFriendsTests(APITestCase):
    def setUp(self):
        self.alice = User.objects.create_user(
            username="alice", email="alice@example.com", password="StrongPassword!2026"
        )
        self.bob = User.objects.create_user(
            username="bob", email="bob@example.com", password="StrongPassword!2026"
        )
        self.bob_public = Project.objects.create(
            owner=self.bob, title="Bob Public", public=True
        )
        self.bob_private = Project.objects.create(
            owner=self.bob, title="Bob Private", public=False
        )
        Card.objects.create(
            project=self.bob_public, text="Hello", x=0, y=0, width=100, height=100, index=10
        )

    def test_view_and_copy_public_projects(self):
        self.client.force_authenticate(user=self.alice)
        res_list = self.client.get(f"/api/users/{self.bob.id}/projects/")
        self.assertEqual(res_list.status_code, status.HTTP_200_OK)
        self.assertEqual([p["title"] for p in res_list.data], ["Bob Public"])

        res_copy_private = self.client.post(f"/api/projects/{self.bob_private.id}/copy/")
        self.assertEqual(res_copy_private.status_code, status.HTTP_404_NOT_FOUND)

        res_copy = self.client.post(f"/api/projects/{self.bob_public.id}/copy/")
        self.assertEqual(res_copy.status_code, status.HTTP_201_CREATED)
        self.assertEqual(res_copy.data["project"]["owner"], self.alice.id)
        self.assertEqual(len(res_copy.data["cards"]), 1)

    def test_friend_request_accept_and_delete(self):
        self.client.force_authenticate(user=self.alice)
        res_req = self.client.post(
            "/api/friends/request/", {"to_user": self.bob.id}, format="json"
        )
        self.assertEqual(res_req.status_code, status.HTTP_201_CREATED)
        friendship_id = res_req.data["id"]

        self.client.force_authenticate(user=self.bob)
        res_list_bob = self.client.get("/api/friends/")
        self.assertEqual(len(res_list_bob.data["incoming"]), 1)

        res_accept = self.client.post(f"/api/friends/{friendship_id}/accept/")
        self.assertEqual(res_accept.status_code, status.HTTP_200_OK)
        self.assertEqual(res_accept.data["status"], "accepted")

        res_friends = self.client.get("/api/friends/")
        self.assertEqual(len(res_friends.data["friends"]), 1)

        res_del = self.client.delete(f"/api/friends/{friendship_id}/")
        self.assertEqual(res_del.status_code, status.HTTP_204_NO_CONTENT)


class CollaborativeEditingTests(APITestCase):
    def setUp(self):
        self.owner = User.objects.create_user(
            username="owner", email="owner@example.com", password="StrongPassword!2026"
        )
        self.project = Project.objects.create(owner=self.owner, title="Collab Board")

    def test_collab_join_and_edit_via_token_without_friendship(self):
        res_join = self.client.get(f"/api/collab/{self.project.collab_token}/")
        self.assertEqual(res_join.status_code, status.HTTP_200_OK)
        self.assertEqual(res_join.data["project"]["title"], "Collab Board")

        # Collaborator creates and updates a card using X-Collab-Token header
        headers = {"HTTP_X_COLLAB_TOKEN": str(self.project.collab_token)}
        res_create = self.client.post(
            "/api/cards/",
            {
                "project": self.project.id,
                "text": "Added by collaborator",
                "x": 10,
                "y": 20,
                "width": 120,
                "height": 100,
                "index": 10,
            },
            format="json",
            **headers,
        )
        self.assertEqual(res_create.status_code, status.HTTP_201_CREATED)
        card_id = res_create.data["id"]

        res_patch = self.client.patch(
            f"/api/cards/{card_id}/",
            {"text": "Updated live"},
            format="json",
            **headers,
        )
        self.assertEqual(res_patch.status_code, status.HTTP_200_OK)
        self.assertEqual(res_patch.data["text"], "Updated live")

        # Invalid token rejected
        res_bad = self.client.get(
            f"/api/cards/?project={self.project.id}",
            HTTP_X_COLLAB_TOKEN="00000000-0000-0000-0000-000000000000",
        )
        self.assertEqual(res_bad.status_code, status.HTTP_401_UNAUTHORIZED)


class CollaborativeWebsocketTests(TransactionTestCase):
    def test_websocket_presence_and_realtime_sync(self):
        owner = User.objects.create_user(
            username="ws_owner", email="ws@example.com", password="StrongPassword!2026"
        )
        project = Project.objects.create(owner=owner, title="Live Board")

        async def scenario():
            origin_headers = [(b"origin", b"http://localhost:5173")]
            communicator = WebsocketCommunicator(
                asgi_application,
                f"/ws/collab/{project.collab_token}/?name=Alice",
                headers=origin_headers,
            )
            connected, _ = await communicator.connect()
            self.assertTrue(connected)

            presence_msg = await communicator.receive_json_from()
            self.assertEqual(presence_msg["type"], "presence")
            self.assertIn("Alice", presence_msg["payload"]["participants"])

            peer = WebsocketCommunicator(
                asgi_application,
                f"/ws/collab/{project.collab_token}/?name=Bob",
                headers=origin_headers,
            )
            peer_connected, _ = await peer.connect()
            self.assertTrue(peer_connected)

            # Drain presence updates on both sockets
            await communicator.receive_json_from()
            await peer.receive_json_from()

            await communicator.send_json_to({"type": "cursor_move", "x": 120.5, "y": -40})
            cursor_msg = await peer.receive_json_from()
            self.assertEqual(cursor_msg["type"], "cursor_move")
            self.assertEqual(cursor_msg["payload"]["name"], "Alice")
            self.assertEqual(cursor_msg["payload"]["x"], 120.5)
            self.assertEqual(cursor_msg["payload"]["y"], -40.0)

            await communicator.disconnect()
            await peer.disconnect()

        async_to_sync(scenario)()


class ProjectAuthorizationSecurityTests(APITestCase):
    """Ticket #86: Project authorization & collab_token leak protection."""

    def setUp(self):
        self.owner = User.objects.create_user(
            username="sec_owner", email="sec_owner@example.com", password="StrongPassword!2026"
        )
        self.collab = User.objects.create_user(
            username="sec_collab", email="sec_collab@example.com", password="StrongPassword!2026"
        )
        self.other = User.objects.create_user(
            username="sec_other", email="sec_other@example.com", password="StrongPassword!2026"
        )
        self.project = Project.objects.create(
            owner=self.owner, title="Protected Board", public=True
        )
        self.project.collaborators.add(self.collab)

    def test_shared_and_public_project_endpoints_exclude_collab_token_and_private_fields(self):
        res_shared = self.client.get(f"/api/shared/{self.project.share_token}/")
        self.assertEqual(res_shared.status_code, status.HTTP_200_OK)
        proj_data = res_shared.data["project"]
        self.assertNotIn("collab_token", proj_data)
        self.assertNotIn("collaborators", proj_data)
        self.assertNotIn("collaborator_ids", proj_data)

        self.client.force_authenticate(user=self.other)
        res_public = self.client.get(f"/api/users/{self.owner.id}/projects/")
        self.assertEqual(res_public.status_code, status.HTTP_200_OK)
        self.assertEqual(len(res_public.data), 1)
        self.assertNotIn("collab_token", res_public.data[0])
        self.assertNotIn("collaborators", res_public.data[0])
        self.assertNotIn("collaborator_ids", res_public.data[0])

    def test_delete_project_restricted_to_owner(self):
        # Collaborator gets 403
        self.client.force_authenticate(user=self.collab)
        res_collab = self.client.delete(f"/api/projects/{self.project.id}/")
        self.assertEqual(res_collab.status_code, status.HTTP_403_FORBIDDEN)
        self.assertTrue(Project.objects.filter(pk=self.project.pk).exists())

        # X-Collab-Token holder gets 403
        self.client.force_authenticate(user=None)
        res_token = self.client.delete(
            f"/api/projects/{self.project.id}/",
            HTTP_X_COLLAB_TOKEN=str(self.project.collab_token),
        )
        self.assertEqual(res_token.status_code, status.HTTP_403_FORBIDDEN)
        self.assertTrue(Project.objects.filter(pk=self.project.pk).exists())

        # Owner succeeds
        self.client.force_authenticate(user=self.owner)
        res_owner = self.client.delete(f"/api/projects/{self.project.id}/")
        self.assertEqual(res_owner.status_code, status.HTTP_204_NO_CONTENT)
        self.assertFalse(Project.objects.filter(pk=self.project.pk).exists())

    def test_collaborator_and_collab_token_cannot_modify_owner_only_fields(self):
        # Collaborator rejected on public, collaborator_ids, owner
        self.client.force_authenticate(user=self.collab)
        for payload in (
            {"public": False},
            {"collaborator_ids": [self.other.id]},
            {"owner": self.collab.id},
        ):
            res = self.client.patch(
                f"/api/projects/{self.project.id}/", payload, format="json"
            )
            self.assertEqual(res.status_code, status.HTTP_403_FORBIDDEN)

        # Collaborator can still update allowed fields
        res_ok = self.client.patch(
            f"/api/projects/{self.project.id}/", {"title": "Collab Renamed"}, format="json"
        )
        self.assertEqual(res_ok.status_code, status.HTTP_200_OK)

        # X-Collab-Token holder rejected on public, collaborator_ids, owner
        self.client.force_authenticate(user=None)
        headers = {"HTTP_X_COLLAB_TOKEN": str(self.project.collab_token)}
        for payload in (
            {"public": False},
            {"collaborator_ids": []},
            {"owner": self.other.id},
        ):
            res = self.client.patch(
                f"/api/projects/{self.project.id}/", payload, format="json", **headers
            )
            self.assertEqual(res.status_code, status.HTTP_403_FORBIDDEN)

        # Owner can modify public and collaborator_ids
        self.client.force_authenticate(user=self.owner)
        res_owner = self.client.patch(
            f"/api/projects/{self.project.id}/",
            {"public": False, "collaborator_ids": [self.other.id]},
            format="json",
        )
        self.assertEqual(res_owner.status_code, status.HTTP_200_OK)
        self.project.refresh_from_db()
        self.assertFalse(self.project.public)
        self.assertEqual(list(self.project.collaborators.values_list("id", flat=True)), [self.other.id])

    def test_create_project_requires_jwt_rejects_collab_token_only(self):
        res = self.client.post(
            "/api/projects/",
            {"title": "Unauthorized Create"},
            format="json",
            HTTP_X_COLLAB_TOKEN=str(self.project.collab_token),
        )
        self.assertEqual(res.status_code, status.HTTP_401_UNAUTHORIZED)


class PasswordHashingAndSecretsTests(APITestCase):
    """Ticket #87: Transparent Argon2 migration & secrets hardening."""

    def test_new_user_uses_argon2_hasher(self):
        res = self.client.post(
            reverse("register"),
            {
                "username": "argon_user",
                "email": "argon@example.com",
                "password": "StrongPassword!2026",
            },
            format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_201_CREATED)
        user = User.objects.get(username="argon_user")
        self.assertTrue(user.password.startswith("argon2$"))

    def test_transparent_sha256_to_argon2_migration_on_login(self):
        raw_password = "LegacyPassword!2026"
        hasher = CustomSHA256Hasher()
        legacy_hash = hasher.encode(raw_password, hasher.salt())
        self.assertTrue(legacy_hash.startswith("custom_sha256$"))

        user = User(username="legacy_user", email="legacy@example.com", password=legacy_hash)
        user.save()

        res = self.client.post(
            reverse("login"),
            {"username": "legacy_user", "password": raw_password},
            format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        user.refresh_from_db()
        self.assertTrue(user.password.startswith("argon2$"))
        self.assertTrue(user.check_password(raw_password))

    def test_custom_sha256_safe_summary_masks_salt_and_hash(self):
        hasher = CustomSHA256Hasher()
        salt = hasher.salt()
        encoded = hasher.encode("StrongPassword!2026", salt)
        _, _, hash_final = encoded.split("$", 2)

        summary = hasher.safe_summary(encoded)
        self.assertEqual(summary["algorithm"], "custom_sha256")
        self.assertNotEqual(summary["salt"], salt)
        self.assertIn("*", summary["salt"])
        self.assertNotEqual(summary["hash"], hash_final)
        self.assertIn("*", summary["hash"])

    def test_secret_key_required_when_debug_false(self):
        for bad_value in (
            "",
            _DEFAULT_INSECURE_SECRET_KEY,
            "replace-with-a-long-random-secret-key",
            "django-insecure-custom-key",
        ):
            with self.assertRaises(ImproperlyConfigured):
                resolve_secret_key(debug=False, env_value=bad_value, running_tests=False)

        self.assertEqual(
            resolve_secret_key(
                debug=False,
                env_value="prod-strong-secret-key-9876543210",
                running_tests=False,
            ),
            "prod-strong-secret-key-9876543210",
        )
        self.assertEqual(
            resolve_secret_key(debug=True, env_value="", running_tests=False),
            _DEFAULT_INSECURE_SECRET_KEY,
        )

    def test_custom_password_pepper_unified_with_settings(self):
        hasher = CustomSHA256Hasher()
        salt = hasher.salt()
        with override_settings(CUSTOM_PASSWORD_PEPPER="PepperOne!"):
            encoded = hasher.encode("SecretPass!2026", salt)
            self.assertTrue(hasher.verify("SecretPass!2026", encoded))
        with override_settings(CUSTOM_PASSWORD_PEPPER="PepperTwo!"):
            self.assertFalse(hasher.verify("SecretPass!2026", encoded))


class OAuthHardeningAndJwtLifecycleTests(APITestCase):
    """Ticket #88: OAuth2 hardening, JWT rotation/blacklist, throttling, and surface reduction."""

    def setUp(self):
        cache.clear()
        self.password = "StrongPassword!2026"
        self.user = User.objects.create_user(
            username="jwt_user", email="jwt_user@example.com", password=self.password
        )

    @patch("quickstart.oauth._http_json")
    @override_settings(
        GOOGLE_OAUTH_CLIENT_ID="g-id",
        GOOGLE_OAUTH_CLIENT_SECRET="g-secret",
    )
    def test_google_oauth_rejects_unverified_email(self, mock_http):
        mock_http.side_effect = [
            {"access_token": "tok"},
            {"email": "unverified@example.com", "email_verified": False, "name": "Unverified"},
        ]
        res = self.client.post(
            reverse("oauth_google"),
            {"code": "code-1", "redirect_uri": "http://localhost:5173"},
            format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertFalse(User.objects.filter(email="unverified@example.com").exists())

    @patch("quickstart.oauth._http_json")
    @override_settings(
        GITHUB_OAUTH_CLIENT_ID="gh-id",
        GITHUB_OAUTH_CLIENT_SECRET="gh-secret",
    )
    def test_github_oauth_requires_verified_email_from_emails_endpoint(self, mock_http):
        # Profile has an email, but /user/emails reports it unverified -> rejected
        mock_http.side_effect = [
            {"access_token": "tok"},
            {"login": "ghuser", "email": "spoof@example.com"},
            [{"email": "spoof@example.com", "primary": True, "verified": False}],
        ]
        res_bad = self.client.post(
            reverse("oauth_github"),
            {"code": "gh-1", "redirect_uri": "http://localhost:5173"},
            format="json",
        )
        self.assertEqual(res_bad.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertFalse(User.objects.filter(email="spoof@example.com").exists())

        # Verified email in /user/emails -> succeeds
        mock_http.side_effect = [
            {"access_token": "tok"},
            {"login": "ghuser", "email": None},
            [{"email": "verified@github.com", "primary": True, "verified": True}],
        ]
        res_ok = self.client.post(
            reverse("oauth_github"),
            {"code": "gh-2", "redirect_uri": "http://localhost:5173"},
            format="json",
        )
        self.assertEqual(res_ok.status_code, status.HTTP_200_OK)
        self.assertTrue(User.objects.filter(email="verified@github.com").exists())

    @patch("quickstart.views.exchange_google_code")
    def test_oauth_refuses_auto_linking_to_staff_and_superuser(self, mock_exchange):
        User.objects.create_user(
            username="staff_admin",
            email="staff@example.com",
            password=self.password,
            is_staff=True,
        )
        User.objects.create_superuser(
            username="super_admin",
            email="super@example.com",
            password=self.password,
        )

        for admin_email in ("staff@example.com", "super@example.com"):
            mock_exchange.return_value = (admin_email, "Admin")
            res = self.client.post(
                reverse("oauth_google"),
                {"code": "code-admin", "redirect_uri": "http://localhost:5173"},
                format="json",
            )
            self.assertEqual(res.status_code, status.HTTP_403_FORBIDDEN)

    @patch("quickstart.views.exchange_google_code")
    def test_oauth_redirect_uri_allowlist_and_state_validation(self, mock_exchange):
        mock_exchange.return_value = ("allowed@example.com", "Allowed")

        for bad_uri in (
            "https://evil.example.com/callback",
            "http://localhost:5173.evil.com",
            "javascript:alert(1)",
            "http://localhost:5173/../../etc/passwd",
        ):
            res = self.client.post(
                reverse("oauth_google"),
                {"code": "code-1", "redirect_uri": bad_uri},
                format="json",
            )
            self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)

        # Invalid state rejected
        res_bad_state = self.client.post(
            reverse("oauth_google"),
            {"code": "code-1", "redirect_uri": "http://localhost:5173", "state": "forged"},
            format="json",
        )
        self.assertEqual(res_bad_state.status_code, status.HTTP_400_BAD_REQUEST)

        # Valid state accepted once, replay rejected
        res_state = self.client.get(reverse("oauth_state"))
        self.assertEqual(res_state.status_code, status.HTTP_200_OK)
        state_val = res_state.data["state"]

        res_ok = self.client.post(
            reverse("oauth_google"),
            {"code": "code-1", "redirect_uri": "http://localhost:5173", "state": state_val},
            format="json",
        )
        self.assertEqual(res_ok.status_code, status.HTTP_200_OK)

        res_replay = self.client.post(
            reverse("oauth_google"),
            {"code": "code-2", "redirect_uri": "http://localhost:5173", "state": state_val},
            format="json",
        )
        self.assertEqual(res_replay.status_code, status.HTTP_400_BAD_REQUEST)

        # OAUTH_REQUIRE_STATE=True rejects missing state
        with override_settings(OAUTH_REQUIRE_STATE=True):
            res_missing = self.client.post(
                reverse("oauth_google"),
                {"code": "code-3", "redirect_uri": "http://localhost:5173"},
                format="json",
            )
            self.assertEqual(res_missing.status_code, status.HTTP_400_BAD_REQUEST)

    def test_jwt_rotation_logout_password_change_and_deletion_blacklisting(self):
        # 1. Login and verify rotation + blacklisting of old refresh token
        res_login = self.client.post(
            reverse("login"),
            {"username": self.user.username, "password": self.password},
            format="json",
        )
        self.assertEqual(res_login.status_code, status.HTTP_200_OK)
        refresh_1 = res_login.data["refresh"]

        res_ref = self.client.post(
            reverse("token_refresh"), {"refresh": refresh_1}, format="json"
        )
        self.assertEqual(res_ref.status_code, status.HTTP_200_OK)
        self.assertIn("refresh", res_ref.data)
        refresh_2 = res_ref.data["refresh"]
        self.assertNotEqual(refresh_1, refresh_2)

        # Old rotated token must be blacklisted
        res_old = self.client.post(
            reverse("token_refresh"), {"refresh": refresh_1}, format="json"
        )
        self.assertEqual(res_old.status_code, status.HTTP_401_UNAUTHORIZED)

        # 2. Logout blacklists refresh_2
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {res_ref.data['access']}")
        res_logout = self.client.post(
            reverse("logout"), {"refresh": refresh_2}, format="json"
        )
        self.assertEqual(res_logout.status_code, status.HTTP_200_OK)
        res_after_logout = self.client.post(
            reverse("token_refresh"), {"refresh": refresh_2}, format="json"
        )
        self.assertEqual(res_after_logout.status_code, status.HTTP_401_UNAUTHORIZED)

        # 3. Password change blacklists all outstanding tokens
        self.client.credentials()
        res_login2 = self.client.post(
            reverse("login"),
            {"username": self.user.username, "password": self.password},
            format="json",
        )
        refresh_3 = res_login2.data["refresh"]
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {res_login2.data['access']}")
        res_pwd = self.client.post(
            reverse("change_password"),
            {"old_password": self.password, "new_password": "BrandNewPassword!2026"},
            format="json",
        )
        self.assertEqual(res_pwd.status_code, status.HTTP_200_OK)
        res_after_pwd = self.client.post(
            reverse("token_refresh"), {"refresh": refresh_3}, format="json"
        )
        self.assertEqual(res_after_pwd.status_code, status.HTTP_401_UNAUTHORIZED)

        # 4. Account deletion blacklists all outstanding tokens
        self.client.credentials()
        res_login3 = self.client.post(
            reverse("login"),
            {"username": self.user.username, "password": "BrandNewPassword!2026"},
            format="json",
        )
        refresh_4 = res_login3.data["refresh"]
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {res_login3.data['access']}")
        res_del = self.client.delete(reverse("me"))
        self.assertEqual(res_del.status_code, status.HTTP_204_NO_CONTENT)
        res_after_del = self.client.post(
            reverse("token_refresh"), {"refresh": refresh_4}, format="json"
        )
        self.assertEqual(res_after_del.status_code, status.HTTP_401_UNAUTHORIZED)

    def test_oauth_user_can_set_initial_password_without_old_password(self):
        oauth_user = User(username="oauth_only", email="oauth_only@example.com")
        oauth_user.set_unusable_password()
        oauth_user.save()
        self.assertFalse(oauth_user.has_usable_password())

        self.client.force_authenticate(user=oauth_user)
        res_set = self.client.post(
            reverse("change_password"),
            {"new_password": "InitialPassword!2026"},
            format="json",
        )
        self.assertEqual(res_set.status_code, status.HTTP_200_OK)
        oauth_user.refresh_from_db()
        self.assertTrue(oauth_user.has_usable_password())
        self.assertTrue(oauth_user.check_password("InitialPassword!2026"))

        # Now that user has a usable password, old_password is required
        res_missing_old = self.client.post(
            reverse("change_password"),
            {"new_password": "AnotherPassword!2026"},
            format="json",
        )
        self.assertEqual(res_missing_old.status_code, status.HTTP_400_BAD_REQUEST)

    def test_api_auth_removed_and_user_search_empty_query_returns_empty(self):
        res_api_auth = self.client.get("/api-auth/login/")
        self.assertEqual(res_api_auth.status_code, status.HTTP_404_NOT_FOUND)

        self.client.force_authenticate(user=self.user)
        res_empty = self.client.get(reverse("user_search"))
        self.assertEqual(res_empty.status_code, status.HTTP_200_OK)
        self.assertEqual(res_empty.data, [])

        res_spaces = self.client.get(f"{reverse('user_search')}?q=%20%20")
        self.assertEqual(res_spaces.status_code, status.HTTP_200_OK)
        self.assertEqual(res_spaces.data, [])

    def test_throttling_enforced_on_login_and_image_uploads(self):
        throttled_rf = {
            **settings.REST_FRAMEWORK,
            "DEFAULT_THROTTLE_RATES": {
                **settings.REST_FRAMEWORK["DEFAULT_THROTTLE_RATES"],
                "login": "2/min",
                "image_upload": "2/min",
            },
        }
        cache.clear()
        with override_settings(REST_FRAMEWORK=throttled_rf):
            for _ in range(2):
                res = self.client.post(
                    reverse("login"),
                    {"username": self.user.username, "password": "wrong"},
                    format="json",
                )
                self.assertEqual(res.status_code, status.HTTP_401_UNAUTHORIZED)

            res_throttled = self.client.post(
                reverse("login"),
                {"username": self.user.username, "password": "wrong"},
                format="json",
            )
            self.assertEqual(res_throttled.status_code, status.HTTP_429_TOO_MANY_REQUESTS)

            # Image upload throttling on CardViewSet
            project = Project.objects.create(owner=self.user, title="Throttle Board")
            card = Card.objects.create(
                project=project, card_type="image", x=0, y=0, width=100, height=100, index=1
            )
            self.client.force_authenticate(user=self.user)

            def _make_png(name="t.png"):
                buf = io.BytesIO()
                Image.new("RGB", (4, 4), color="blue").save(buf, format="PNG")
                return SimpleUploadedFile(name, buf.getvalue(), content_type="image/png")

            with tempfile.TemporaryDirectory() as tmp_media:
                with override_settings(MEDIA_ROOT=tmp_media):
                    for idx in range(2):
                        res_up = self.client.patch(
                            f"/api/cards/{card.id}/",
                            {"image": _make_png(f"t{idx}.png")},
                            format="multipart",
                        )
                        self.assertEqual(res_up.status_code, status.HTTP_200_OK)

                    res_up_throttled = self.client.patch(
                        f"/api/cards/{card.id}/",
                        {"image": _make_png("t3.png")},
                        format="multipart",
                    )
                    self.assertEqual(
                        res_up_throttled.status_code, status.HTTP_429_TOO_MANY_REQUESTS
                    )

                    # Non-image JSON update is not throttled by image_upload
                    res_json = self.client.patch(
                        f"/api/cards/{card.id}/", {"text": "still works"}, format="json"
                    )
                    self.assertEqual(res_json.status_code, status.HTTP_200_OK)
        cache.clear()


class DataIntegrityTests(APITestCase):
    """Ticket #89: Backend data integrity, cloning, validation, file cleanup, health & admin."""

    def setUp(self):
        self.owner = User.objects.create_user(
            username="integrity_owner",
            email="integrity_owner@example.com",
            password="StrongPassword!2026",
        )
        self.other = User.objects.create_user(
            username="integrity_other",
            email="integrity_other@example.com",
            password="StrongPassword!2026",
        )
        self.project = Project.objects.create(
            owner=self.owner,
            title="Source Board",
            description="Full styled board",
            public=True,
            theme="midnight",
            background_color="#111827",
            background_pattern="grid",
            wire_color="#38bdf8",
            wire_style="straight",
        )

    def _make_png(self, name="img.png", color="red"):
        buf = io.BytesIO()
        Image.new("RGB", (8, 8), color=color).save(buf, format="PNG")
        return SimpleUploadedFile(name, buf.getvalue(), content_type="image/png")

    def test_clone_copies_all_style_fields_and_duplicates_image_file_on_disk(self):
        with tempfile.TemporaryDirectory() as tmp_media:
            with override_settings(MEDIA_ROOT=tmp_media):
                self.client.force_authenticate(user=self.owner)
                res_c1 = self.client.post(
                    "/api/cards/",
                    {
                        "project": self.project.id,
                        "card_type": "image_text",
                        "text": "Styled Card",
                        "image": self._make_png("orig.png"),
                        "background_color": "#fef08a",
                        "text_color": "#1e293b",
                        "border_color": "#ef4444",
                        "border_width": 6,
                        "border_radius": 24,
                        "shadow": "lg",
                        "text_align": "right",
                        "font_family": "serif",
                        "font_size": 22,
                        "font_bold": True,
                        "font_italic": True,
                        "font_underline": True,
                        "opacity": 0.85,
                        "x": 10,
                        "y": 20,
                        "width": 200,
                        "height": 150,
                        "index": 3,
                    },
                    format="multipart",
                )
                self.assertEqual(res_c1.status_code, status.HTTP_201_CREATED)
                c1 = Card.objects.get(pk=res_c1.data["id"])
                c2 = Card.objects.create(
                    project=self.project,
                    text="Second",
                    x=300,
                    y=20,
                    width=120,
                    height=100,
                    index=4,
                )
                Wire.objects.create(
                    project=self.project,
                    fromId=c1.id,
                    fromSide="e",
                    toId=c2.id,
                    toSide="w",
                    color="#22c55e",
                    style="dashed",
                    stroke_width=5,
                    label="Flow",
                    arrow_mode="both",
                )

                self.client.force_authenticate(user=self.other)
                res_copy = self.client.post(f"/api/projects/{self.project.id}/copy/")
                self.assertEqual(res_copy.status_code, status.HTTP_201_CREATED)

                cloned_proj = Project.objects.get(pk=res_copy.data["project"]["id"])
                self.assertEqual(cloned_proj.background_pattern, "grid")
                self.assertEqual(cloned_proj.wire_style, "straight")
                self.assertEqual(cloned_proj.background_color, "#111827")
                self.assertEqual(cloned_proj.wire_color, "#38bdf8")

                cloned_c1 = cloned_proj.cards.get(text="Styled Card")
                self.assertEqual(cloned_c1.border_color, "#ef4444")
                self.assertEqual(cloned_c1.border_width, 6)
                self.assertEqual(cloned_c1.border_radius, 24)
                self.assertEqual(cloned_c1.shadow, "lg")
                self.assertEqual(cloned_c1.text_align, "right")
                self.assertTrue(cloned_c1.font_underline)
                self.assertTrue(cloned_c1.font_bold)
                self.assertTrue(cloned_c1.font_italic)

                # Image file must be duplicated to a distinct path on disk
                self.assertTrue(bool(cloned_c1.image.name))
                self.assertNotEqual(cloned_c1.image.name, c1.image.name)
                self.assertTrue(os.path.exists(c1.image.path))
                self.assertTrue(os.path.exists(cloned_c1.image.path))

                cloned_wire = cloned_proj.wires.first()
                self.assertEqual(cloned_wire.style, "dashed")
                self.assertEqual(cloned_wire.stroke_width, 5)
                self.assertEqual(cloned_wire.label, "Flow")
                self.assertEqual(cloned_wire.arrow_mode, "both")

                # Deleting cloned card removes only the cloned image file, not the source file
                cloned_path = cloned_c1.image.path
                res_del = self.client.delete(f"/api/cards/{cloned_c1.id}/")
                self.assertEqual(res_del.status_code, status.HTTP_204_NO_CONTENT)
                self.assertFalse(os.path.exists(cloned_path))
                self.assertTrue(os.path.exists(c1.image.path))

    def test_clone_rejects_malformed_inputs_with_400_and_rolls_back_atomically(self):
        self.client.force_authenticate(user=self.other)
        initial_project_count = Project.objects.count()
        initial_card_count = Card.objects.count()

        bad_payloads = [
            {"cards": "not-a-list"},
            {"cards": [{"x": "not-a-number", "y": 0, "width": 100, "height": 100, "index": 1}]},
            {"cards": [{"x": 0, "y": 0, "width": 100, "height": 100, "index": 1, "border_color": "red;url(x)"}]},
            {"cards": ["not-a-dict"]},
            {"wires": [{"fromId": "abc", "toId": 1}]},
            ["not-a-dict-root"],
        ]
        for payload in bad_payloads:
            res = self.client.post(
                f"/api/shared/{self.project.share_token}/clone/",
                payload,
                format="json",
            )
            self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST, msg=f"Failed for {payload}")

        self.assertEqual(Project.objects.count(), initial_project_count)
        self.assertEqual(Card.objects.count(), initial_card_count)

    def test_wire_serializer_validates_cards_exist_and_belong_to_project(self):
        self.client.force_authenticate(user=self.owner)
        other_project = Project.objects.create(owner=self.owner, title="Other Board")
        c1 = Card.objects.create(project=self.project, text="A", x=0, y=0, width=100, height=100, index=1)
        c2 = Card.objects.create(project=self.project, text="B", x=200, y=0, width=100, height=100, index=2)
        c_other = Card.objects.create(project=other_project, text="C", x=0, y=0, width=100, height=100, index=1)

        # Non-existent card IDs rejected
        res_missing = self.client.post(
            "/api/wires/",
            {"project": self.project.id, "fromId": 999999, "fromSide": "e", "toId": c2.id, "toSide": "w"},
            format="json",
        )
        self.assertEqual(res_missing.status_code, status.HTTP_400_BAD_REQUEST)

        # Cross-project card ID rejected
        res_cross = self.client.post(
            "/api/wires/",
            {"project": self.project.id, "fromId": c1.id, "fromSide": "e", "toId": c_other.id, "toSide": "w"},
            format="json",
        )
        self.assertEqual(res_cross.status_code, status.HTTP_400_BAD_REQUEST)

        # Valid same-project cards accepted
        res_ok = self.client.post(
            "/api/wires/",
            {"project": self.project.id, "fromId": c1.id, "fromSide": "e", "toId": c2.id, "toSide": "w"},
            format="json",
        )
        self.assertEqual(res_ok.status_code, status.HTTP_201_CREATED)

    def test_card_delete_cascades_attached_wires_and_updates_project_updated_at(self):
        from datetime import timedelta
        from django.utils import timezone

        self.client.force_authenticate(user=self.owner)
        past = timezone.now() - timedelta(hours=2)
        Project.objects.filter(pk=self.project.id).update(updated_at=past)

        res_c1 = self.client.post(
            "/api/cards/",
            {"project": self.project.id, "text": "C1", "x": 0, "y": 0, "width": 100, "height": 100, "index": 1},
            format="json",
        )
        self.assertEqual(res_c1.status_code, status.HTTP_201_CREATED)
        self.project.refresh_from_db()
        self.assertGreater(self.project.updated_at, past)

        c2 = Card.objects.create(project=self.project, text="C2", x=100, y=0, width=100, height=100, index=2)
        Project.objects.filter(pk=self.project.id).update(updated_at=past)
        res_wire = self.client.post(
            "/api/wires/",
            {"project": self.project.id, "fromId": res_c1.data["id"], "fromSide": "e", "toId": c2.id, "toSide": "w"},
            format="json",
        )
        self.assertEqual(res_wire.status_code, status.HTTP_201_CREATED)
        self.project.refresh_from_db()
        self.assertGreater(self.project.updated_at, past)

        # Delete C1 -> attached wire must be cascade-deleted and updated_at refreshed
        Project.objects.filter(pk=self.project.id).update(updated_at=past)
        res_del = self.client.delete(f"/api/cards/{res_c1.data['id']}/")
        self.assertEqual(res_del.status_code, status.HTTP_204_NO_CONTENT)
        self.assertFalse(Wire.objects.filter(pk=res_wire.data["id"]).exists())
        self.project.refresh_from_db()
        self.assertGreater(self.project.updated_at, past)

    def test_non_numeric_id_params_return_400(self):
        self.client.force_authenticate(user=self.owner)
        self.assertEqual(self.client.get("/api/cards/?project=abc").status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(self.client.get("/api/wires/?project=abc").status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(
            self.client.post("/api/friends/request/", {"to_user": "abc"}, format="json").status_code,
            status.HTTP_400_BAD_REQUEST,
        )
        self.assertEqual(
            self.client.post("/api/friends/request/", {"to_user": True}, format="json").status_code,
            status.HTTP_400_BAD_REQUEST,
        )

    def test_card_image_cleanup_on_replace_clear_and_shared_reference(self):
        with tempfile.TemporaryDirectory() as tmp_media:
            with override_settings(MEDIA_ROOT=tmp_media):
                self.client.force_authenticate(user=self.owner)
                res_c = self.client.post(
                    "/api/cards/",
                    {
                        "project": self.project.id,
                        "card_type": "image",
                        "image": self._make_png("first.png", "red"),
                        "x": 0,
                        "y": 0,
                        "width": 100,
                        "height": 100,
                        "index": 1,
                    },
                    format="multipart",
                )
                self.assertEqual(res_c.status_code, status.HTTP_201_CREATED)
                card = Card.objects.get(pk=res_c.data["id"])
                first_path = card.image.path
                self.assertTrue(os.path.exists(first_path))

                # Replace image -> old file deleted
                res_rep = self.client.patch(
                    f"/api/cards/{card.id}/",
                    {"image": self._make_png("second.png", "blue")},
                    format="multipart",
                )
                self.assertEqual(res_rep.status_code, status.HTTP_200_OK)
                card.refresh_from_db()
                second_path = card.image.path
                self.assertFalse(os.path.exists(first_path))
                self.assertTrue(os.path.exists(second_path))

                # If another card references the same image name, clearing one does NOT delete the file
                twin = Card.objects.create(
                    project=self.project,
                    card_type="image",
                    image=card.image.name,
                    x=50,
                    y=50,
                    width=100,
                    height=100,
                    index=2,
                )
                res_clear = self.client.patch(
                    f"/api/cards/{card.id}/",
                    {"image": None},
                    format="json",
                )
                self.assertEqual(res_clear.status_code, status.HTTP_200_OK)
                self.assertTrue(os.path.exists(second_path))

                # Deleting the last card referencing it deletes the file
                res_del_twin = self.client.delete(f"/api/cards/{twin.id}/")
                self.assertEqual(res_del_twin.status_code, status.HTTP_204_NO_CONTENT)
                self.assertFalse(os.path.exists(second_path))

    def test_color_validation_in_project_card_and_wire_serializers(self):
        self.client.force_authenticate(user=self.owner)
        res_bad_proj = self.client.patch(
            f"/api/projects/{self.project.id}/",
            {"background_color": "#12; background: url(evil)"},
            format="json",
        )
        self.assertEqual(res_bad_proj.status_code, status.HTTP_400_BAD_REQUEST)

        res_ok_proj = self.client.patch(
            f"/api/projects/{self.project.id}/",
            {"background_color": "#112233aa", "wire_color": "rgba(10, 20, 30, 0.5)"},
            format="json",
        )
        self.assertEqual(res_ok_proj.status_code, status.HTTP_200_OK)

        res_bad_card = self.client.post(
            "/api/cards/",
            {
                "project": self.project.id,
                "text": "Bad color",
                "border_color": "#zzzzzz",
                "x": 0,
                "y": 0,
                "width": 100,
                "height": 100,
                "index": 1,
            },
            format="json",
        )
        self.assertEqual(res_bad_card.status_code, status.HTTP_400_BAD_REQUEST)

        c1 = Card.objects.create(project=self.project, text="A", x=0, y=0, width=100, height=100, index=1)
        c2 = Card.objects.create(project=self.project, text="B", x=100, y=0, width=100, height=100, index=2)
        res_bad_wire = self.client.post(
            "/api/wires/",
            {
                "project": self.project.id,
                "fromId": c1.id,
                "fromSide": "e",
                "toId": c2.id,
                "toSide": "w",
                "color": "expression(alert(1))",
            },
            format="json",
        )
        self.assertEqual(res_bad_wire.status_code, status.HTTP_400_BAD_REQUEST)

    def test_email_backend_admin_registration_and_health_endpoint(self):
        from django.contrib import admin as django_admin

        self.assertTrue(hasattr(settings, "EMAIL_BACKEND"))
        self.assertFalse(hasattr(settings, "MAILERS"))
        for model in (Project, Card, Wire, Friendship):
            self.assertIn(model, django_admin.site._registry)

        res = self.client.get("/api/health/")
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        self.assertEqual(res.data, {"status": "ok"})

    def test_friendship_mutual_request_and_oauth_username_collision_safety(self):
        from django.db import IntegrityError
        from quickstart.oauth import get_or_create_oauth_user

        self.client.force_authenticate(user=self.owner)
        res1 = self.client.post("/api/friends/request/", {"to_user": self.other.id}, format="json")
        self.assertEqual(res1.status_code, status.HTTP_201_CREATED)

        # Mutual request auto-accepts atomically without creating duplicate pair
        self.client.force_authenticate(user=self.other)
        res2 = self.client.post("/api/friends/request/", {"to_user": self.owner.id}, format="json")
        self.assertEqual(res2.status_code, status.HTTP_200_OK)
        self.assertEqual(res2.data["status"], Friendship.Status.ACCEPTED)
        self.assertEqual(Friendship.objects.count(), 1)

        # OAuth user creation retries safely on IntegrityError username race
        real_save = User.save
        call_count = {"n": 0}

        def flaky_save(user_self, *args, **kwargs):
            call_count["n"] += 1
            if call_count["n"] == 1:
                raise IntegrityError("duplicate username race")
            return real_save(user_self, *args, **kwargs)

        with patch.object(User, "save", flaky_save):
            created_user, created = get_or_create_oauth_user("race@example.com", "racer")
        self.assertTrue(created)
        self.assertEqual(created_user.email, "race@example.com")
        self.assertGreaterEqual(call_count["n"], 2)


class PostgresRedisAndQueryOptimizationTests(APITestCase):
    """Ticket #93: PostgreSQL DATABASE_URL, Redis presence store, DB indexes & N+1 elimination."""

    def test_database_url_configuration_and_sqlite_fallback(self):
        from back.settings import build_databases_config

        sqlite_cfg = build_databases_config("")
        self.assertEqual(sqlite_cfg["default"]["ENGINE"], "django.db.backends.sqlite3")

        pg_cfg = build_databases_config(
            "postgres://junie_user:secret@db.internal:5432/junie_prod",
            conn_max_age=120,
            ssl_require=False,
        )
        self.assertEqual(pg_cfg["default"]["ENGINE"], "django.db.backends.postgresql")
        self.assertEqual(pg_cfg["default"]["NAME"], "junie_prod")
        self.assertEqual(pg_cfg["default"]["USER"], "junie_user")
        self.assertEqual(pg_cfg["default"]["HOST"], "db.internal")
        self.assertEqual(pg_cfg["default"]["PORT"], 5432)
        self.assertEqual(pg_cfg["default"]["CONN_MAX_AGE"], 120)

    def test_project_endpoints_avoid_n_plus_1_queries(self):
        owner = User.objects.create_user(
            username="n1_owner", email="n1_owner@example.com", password="StrongPassword!2026"
        )
        viewer = User.objects.create_user(
            username="n1_viewer", email="n1_viewer@example.com", password="StrongPassword!2026"
        )
        projects = []
        for idx in range(6):
            p = Project.objects.create(owner=owner, title=f"Board {idx}", public=True)
            c1 = Card.objects.create(project=p, text="C1", x=0, y=0, width=100, height=100, index=1)
            c2 = Card.objects.create(project=p, text="C2", x=100, y=0, width=100, height=100, index=2)
            Wire.objects.create(project=p, fromId=c1.id, fromSide="e", toId=c2.id, toSide="w")
            projects.append(p)

        self.client.force_authenticate(user=owner)
        # Constant queries regardless of 6 projects (1 main + 3 prefetches = 4)
        with self.assertNumQueries(4):
            res_list = self.client.get("/api/projects/")
        self.assertEqual(res_list.status_code, status.HTTP_200_OK)
        self.assertEqual(len(res_list.data), 6)

        self.client.force_authenticate(user=viewer)
        # User lookup (1) + projects (1) + cards prefetch (1) + wires prefetch (1) = 4
        with self.assertNumQueries(4):
            res_pub = self.client.get(f"/api/users/{owner.id}/projects/")
        self.assertEqual(res_pub.status_code, status.HTTP_200_OK)
        self.assertEqual(len(res_pub.data), 6)

        self.client.force_authenticate(user=None)
        # SharedProjectDetailView: project+owner (1) + cards (1) + comments (1) + reactions (1) + wires (1) = 5
        with self.assertNumQueries(5):
            res_shared = self.client.get(f"/api/shared/{projects[0].share_token}/")
        self.assertEqual(res_shared.status_code, status.HTTP_200_OK)

        # CollabProjectDetailView: project+owner (1) + collaborators (1) + cards (1) + comments (1) + reactions (1) + wires (1) = 6
        with self.assertNumQueries(6):
            res_collab = self.client.get(f"/api/collab/{projects[0].collab_token}/")
        self.assertEqual(res_collab.status_code, status.HTTP_200_OK)

    def test_redis_presence_store_with_mocked_redis_client(self):
        from quickstart import consumers

        class FakeAsyncRedis:
            def __init__(self, store, ttls):
                self.store = store
                self.ttls = ttls

            async def hset(self, key, field, value):
                self.store.setdefault(key, {})[field] = value

            async def expire(self, key, ttl):
                self.ttls[key] = ttl

            async def hdel(self, key, field):
                if key in self.store:
                    self.store[key].pop(field, None)

            async def hlen(self, key):
                return len(self.store.get(key, {}))

            async def delete(self, key):
                self.store.pop(key, None)

            async def hvals(self, key):
                return list(self.store.get(key, {}).values())

            async def aclose(self):
                return None

        backing_store = {}
        ttls = {}

        async def scenario():
            with patch.object(
                consumers,
                "_get_redis_client",
                side_effect=lambda: FakeAsyncRedis(backing_store, ttls),
            ):
                await consumers._presence_set("collab_abc", "ch1", "Alice")
                await consumers._presence_set("collab_abc", "ch2", "Bob")
                participants = await consumers._presence_list("collab_abc")
                self.assertCountEqual(participants, ["Alice", "Bob"])
                self.assertEqual(
                    ttls[f"{consumers.PRESENCE_KEY_PREFIX}collab_abc"],
                    consumers.PRESENCE_TTL_SECONDS,
                )

                has_more = await consumers._presence_remove("collab_abc", "ch1")
                self.assertTrue(has_more)
                self.assertEqual(await consumers._presence_list("collab_abc"), ["Bob"])

                has_more = await consumers._presence_remove("collab_abc", "ch2")
                self.assertFalse(has_more)
                self.assertNotIn(f"{consumers.PRESENCE_KEY_PREFIX}collab_abc", backing_store)

        async_to_sync(scenario)()


class WebsocketHardeningTests(TransactionTestCase):
    """Ticket #92 (backend): Origin validation, safe UTF-8 QS, finite coords, throttling, update_name & broadcasts."""

    def test_origin_validator_rejects_disallowed_or_missing_origin(self):
        owner = User.objects.create_user(
            username="ws_sec_owner", email="ws_sec@example.com", password="StrongPassword!2026"
        )
        project = Project.objects.create(owner=owner, title="Origin Guard Board")

        async def scenario():
            # Missing Origin header rejected
            no_origin = WebsocketCommunicator(
                asgi_application,
                f"/ws/collab/{project.collab_token}/?name=NoOrigin",
            )
            connected, _ = await no_origin.connect()
            self.assertFalse(connected)

            # Disallowed Origin rejected
            evil_origin = WebsocketCommunicator(
                asgi_application,
                f"/ws/collab/{project.collab_token}/?name=Evil",
                headers=[(b"origin", b"https://evil.example.com")],
            )
            connected, _ = await evil_origin.connect()
            self.assertFalse(connected)

            # Allowed Origin accepted
            ok_origin = WebsocketCommunicator(
                asgi_application,
                f"/ws/collab/{project.collab_token}/?name=Good",
                headers=[(b"origin", b"http://localhost:5173")],
            )
            connected, _ = await ok_origin.connect()
            self.assertTrue(connected)
            await ok_origin.disconnect()

        async_to_sync(scenario)()

    def test_invalid_utf8_query_string_and_invalid_cursor_coords_handled_safely(self):
        from quickstart.consumers import _is_finite_number

        self.assertFalse(_is_finite_number(True))
        self.assertFalse(_is_finite_number(False))
        self.assertFalse(_is_finite_number(float("nan")))
        self.assertFalse(_is_finite_number(float("inf")))
        self.assertFalse(_is_finite_number(float("-inf")))
        self.assertFalse(_is_finite_number("123"))
        self.assertTrue(_is_finite_number(0))
        self.assertTrue(_is_finite_number(-42.5))

        owner = User.objects.create_user(
            username="ws_utf8_owner", email="ws_utf8@example.com", password="StrongPassword!2026"
        )
        project = Project.objects.create(owner=owner, title="UTF8 Board")

        async def scenario():
            origin_headers = [(b"origin", b"http://localhost:5173")]
            # Invalid UTF-8 bytes in query_string must not crash
            comm_bad_qs = WebsocketCommunicator(
                asgi_application,
                f"/ws/collab/{project.collab_token}/",
                headers=origin_headers,
            )
            comm_bad_qs.scope["query_string"] = b"name=\xff\xfeAlice"
            connected, _ = await comm_bad_qs.connect()
            self.assertTrue(connected)
            msg = await comm_bad_qs.receive_json_from()
            self.assertEqual(msg["type"], "presence")

            peer = WebsocketCommunicator(
                asgi_application,
                f"/ws/collab/{project.collab_token}/?name=Peer",
                headers=origin_headers,
            )
            peer_ok, _ = await peer.connect()
            self.assertTrue(peer_ok)
            await comm_bad_qs.receive_json_from()
            await peer.receive_json_from()

            # Boolean coordinates must be ignored (not broadcast)
            await comm_bad_qs.send_json_to({"type": "cursor_move", "x": True, "y": 10})
            self.assertTrue(await peer.receive_nothing(timeout=0.1))

            await comm_bad_qs.disconnect()
            await peer.disconnect()

        async_to_sync(scenario)()

    def test_cursor_move_throttling_and_update_name(self):
        owner = User.objects.create_user(
            username="ws_thr_owner", email="ws_thr@example.com", password="StrongPassword!2026"
        )
        project = Project.objects.create(owner=owner, title="Throttle & Name Board")

        async def scenario():
            origin_headers = [(b"origin", b"http://localhost:5173")]
            alice = WebsocketCommunicator(
                asgi_application,
                f"/ws/collab/{project.collab_token}/?name=Alice",
                headers=origin_headers,
            )
            bob = WebsocketCommunicator(
                asgi_application,
                f"/ws/collab/{project.collab_token}/?name=Bob",
                headers=origin_headers,
            )
            self.assertTrue((await alice.connect())[0])
            await alice.receive_json_from()
            self.assertTrue((await bob.connect())[0])
            await alice.receive_json_from()
            await bob.receive_json_from()

            # Rapid cursor moves: first delivered, immediate second throttled
            await alice.send_json_to({"type": "cursor_move", "x": 10, "y": 20})
            await alice.send_json_to({"type": "cursor_move", "x": 99, "y": 99})
            first = await bob.receive_json_from()
            self.assertEqual(first["type"], "cursor_move")
            self.assertEqual(first["payload"]["x"], 10.0)
            self.assertTrue(await bob.receive_nothing(timeout=0.05))

            # update_name updates presence without reconnecting
            await alice.send_json_to({"type": "update_name", "name": "Alice Pro"})
            presence_for_bob = await bob.receive_json_from()
            self.assertEqual(presence_for_bob["type"], "presence")
            self.assertIn("Alice Pro", presence_for_bob["payload"]["participants"])
            self.assertNotIn("Alice", presence_for_bob["payload"]["participants"])

            await alice.disconnect()
            await bob.disconnect()

        async_to_sync(scenario)()

    def test_project_deleted_and_card_project_change_ws_broadcasts(self):
        from rest_framework.test import APIClient

        owner = User.objects.create_user(
            username="ws_del_owner", email="ws_del@example.com", password="StrongPassword!2026"
        )
        project_a = Project.objects.create(owner=owner, title="Board A")
        project_b = Project.objects.create(owner=owner, title="Board B")
        card = Card.objects.create(
            project=project_a, text="Movable", x=0, y=0, width=100, height=100, index=1
        )

        api_client = APIClient()
        api_client.force_authenticate(user=owner)

        async def scenario():
            origin_headers = [(b"origin", b"http://localhost:5173")]
            peer_a = WebsocketCommunicator(
                asgi_application,
                f"/ws/collab/{project_a.collab_token}/?name=WatcherA",
                headers=origin_headers,
            )
            self.assertTrue((await peer_a.connect())[0])
            await peer_a.receive_json_from()  # initial presence

            # Move card from project A to project B -> peer A receives card_deleted
            res_move = await sync_to_async(api_client.patch)(
                f"/api/cards/{card.id}/",
                {"project": project_b.id},
                format="json",
            )
            self.assertEqual(res_move.status_code, status.HTTP_200_OK)
            del_card_msg = await peer_a.receive_json_from()
            self.assertEqual(del_card_msg["type"], "card_deleted")
            self.assertEqual(del_card_msg["payload"]["id"], card.id)

            # Delete project A -> peer A receives project_deleted
            res_del_proj = await sync_to_async(api_client.delete)(
                f"/api/projects/{project_a.id}/"
            )
            self.assertEqual(res_del_proj.status_code, status.HTTP_204_NO_CONTENT)
            del_proj_msg = await peer_a.receive_json_from()
            self.assertEqual(del_proj_msg["type"], "project_deleted")
            self.assertEqual(del_proj_msg["payload"]["id"], project_a.id)

            await peer_a.disconnect()

        async_to_sync(scenario)()


class BulkCardUpdateTests(APITestCase):
    """Ticket #96: PATCH /api/cards/bulk/ atomic updates, permissions, and aliases."""

    def setUp(self):
        self.owner = User.objects.create_user(
            username="bulk_owner", email="bulk_owner@example.com", password="StrongPassword!2026"
        )
        self.editor = User.objects.create_user(
            username="bulk_editor", email="bulk_editor@example.com", password="StrongPassword!2026"
        )
        self.viewer = User.objects.create_user(
            username="bulk_viewer", email="bulk_viewer@example.com", password="StrongPassword!2026"
        )
        self.outsider = User.objects.create_user(
            username="bulk_outsider", email="bulk_outsider@example.com", password="StrongPassword!2026"
        )
        self.project = Project.objects.create(owner=self.owner, title="Bulk Board")
        ProjectCollaborator.objects.create(
            project=self.project, user=self.editor, role=ProjectCollaborator.Role.EDITOR
        )
        ProjectCollaborator.objects.create(
            project=self.project, user=self.viewer, role=ProjectCollaborator.Role.VIEWER
        )
        self.other_project = Project.objects.create(owner=self.outsider, title="Other Board")
        self.c1 = Card.objects.create(
            project=self.project, text="Card 1", x=0, y=0, width=100, height=100, index=1
        )
        self.c2 = Card.objects.create(
            project=self.project, text="Card 2", x=50, y=50, width=100, height=100, index=2
        )
        self.other_card = Card.objects.create(
            project=self.other_project, text="Secret", x=0, y=0, width=100, height=100, index=1
        )

    def test_bulk_update_with_updates_and_cards_alias_and_touches_updated_at(self):
        self.client.force_authenticate(user=self.owner)
        old_updated_at = self.project.updated_at

        res = self.client.patch(
            "/api/cards/bulk/",
            {
                "updates": [
                    {"id": self.c1.id, "x": 120.5, "y": 240.0, "text": "Moved 1"},
                    {"id": self.c2.id, "x": 300.0, "y": 400.0, "index": 5},
                ]
            },
            format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        self.assertEqual(len(res.data["cards"]), 2)
        self.c1.refresh_from_db()
        self.c2.refresh_from_db()
        self.project.refresh_from_db()
        self.assertEqual(self.c1.x, 120.5)
        self.assertEqual(self.c1.text, "Moved 1")
        self.assertEqual(self.c2.x, 300.0)
        self.assertEqual(self.c2.index, 5)
        self.assertGreaterEqual(self.project.updated_at, old_updated_at)

        # Also supports 'cards' alias
        res_alias = self.client.patch(
            "/api/cards/bulk/",
            {"cards": [{"id": self.c1.id, "x": 10.0}]},
            format="json",
        )
        self.assertEqual(res_alias.status_code, status.HTTP_200_OK)
        self.c1.refresh_from_db()
        self.assertEqual(self.c1.x, 10.0)

    def test_bulk_update_permissions_editor_collab_token_viewer_and_outsider(self):
        # Editor collaborator succeeds
        self.client.force_authenticate(user=self.editor)
        res_editor = self.client.patch(
            "/api/cards/bulk/",
            {"updates": [{"id": self.c1.id, "x": 77.0}]},
            format="json",
        )
        self.assertEqual(res_editor.status_code, status.HTTP_200_OK)

        # Collab token succeeds when collab_enabled=True
        self.client.force_authenticate(user=None)
        res_token = self.client.patch(
            "/api/cards/bulk/",
            {"updates": [{"id": self.c2.id, "y": 88.0}]},
            format="json",
            HTTP_X_COLLAB_TOKEN=str(self.project.collab_token),
        )
        self.assertEqual(res_token.status_code, status.HTTP_200_OK)

        # Viewer collaborator rejected with 403
        self.client.force_authenticate(user=self.viewer)
        res_viewer = self.client.patch(
            "/api/cards/bulk/",
            {"updates": [{"id": self.c1.id, "x": 999.0}]},
            format="json",
        )
        self.assertEqual(res_viewer.status_code, status.HTTP_403_FORBIDDEN)
        self.c1.refresh_from_db()
        self.assertEqual(self.c1.x, 77.0)

        # Owner trying to include outsider's card in batch -> 403 and atomic (c1 untouched)
        self.client.force_authenticate(user=self.owner)
        res_cross = self.client.patch(
            "/api/cards/bulk/",
            {
                "updates": [
                    {"id": self.c1.id, "x": 555.0},
                    {"id": self.other_card.id, "x": 555.0},
                ]
            },
            format="json",
        )
        self.assertEqual(res_cross.status_code, status.HTTP_403_FORBIDDEN)
        self.c1.refresh_from_db()
        self.assertEqual(self.c1.x, 77.0)

    def test_bulk_update_rolls_back_atomically_on_validation_error(self):
        self.client.force_authenticate(user=self.owner)
        res = self.client.patch(
            "/api/cards/bulk/",
            {
                "updates": [
                    {"id": self.c1.id, "text": "Should rollback"},
                    {"id": self.c2.id, "opacity": 99.0},  # invalid opacity > 1.0
                ]
            },
            format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)
        self.c1.refresh_from_db()
        self.assertEqual(self.c1.text, "Card 1")


class BulkCardUpdateWebsocketTests(TransactionTestCase):
    """Ticket #96: PATCH /api/cards/bulk/ broadcasts a single grouped cards_bulk_updated event."""

    def test_bulk_update_broadcasts_single_grouped_ws_event(self):
        from rest_framework.test import APIClient

        owner = User.objects.create_user(
            username="ws_bulk_owner", email="ws_bulk@example.com", password="StrongPassword!2026"
        )
        project = Project.objects.create(owner=owner, title="WS Bulk Board")
        c1 = Card.objects.create(project=project, text="A", x=0, y=0, width=100, height=100, index=1)
        c2 = Card.objects.create(project=project, text="B", x=10, y=10, width=100, height=100, index=2)

        api_client = APIClient()
        api_client.force_authenticate(user=owner)

        async def scenario():
            peer = WebsocketCommunicator(
                asgi_application,
                f"/ws/collab/{project.collab_token}/?name=Peer",
                headers=[(b"origin", b"http://localhost:5173")],
            )
            self.assertTrue((await peer.connect())[0])
            await peer.receive_json_from()  # initial presence

            res = await sync_to_async(api_client.patch)(
                "/api/cards/bulk/",
                {
                    "updates": [
                        {"id": c1.id, "x": 100.0},
                        {"id": c2.id, "y": 200.0},
                    ]
                },
                format="json",
            )
            self.assertEqual(res.status_code, status.HTTP_200_OK)

            event = await peer.receive_json_from()
            self.assertEqual(event["type"], "cards_bulk_updated")
            self.assertEqual(len(event["payload"]["cards"]), 2)
            ids = {c["id"] for c in event["payload"]["cards"]}
            self.assertEqual(ids, {c1.id, c2.id})
            # Must be a single grouped event (no duplicate per-card events)
            self.assertTrue(await peer.receive_nothing(timeout=0.1))

            await peer.disconnect()

        async_to_sync(scenario)()


class ProjectSearchFilterPaginationTests(APITestCase):
    """Ticket #98: Project search, scope filters, sorting, optional pagination & /api/projects/public/."""

    def setUp(self):
        self.alice = User.objects.create_user(
            username="p_alice", email="p_alice@example.com", password="StrongPassword!2026"
        )
        self.bob = User.objects.create_user(
            username="p_bob", email="p_bob@example.com", password="StrongPassword!2026"
        )
        self.p1 = Project.objects.create(
            owner=self.alice, title="Alpha Roadmap", description="Q1 planning", public=True
        )
        self.p2 = Project.objects.create(
            owner=self.alice, title="Beta Notes", description="Secret architecture", public=False
        )
        self.p3 = Project.objects.create(
            owner=self.bob, title="Gamma Shared", description="Shared alpha board", public=False
        )
        ProjectCollaborator.objects.create(
            project=self.p3, user=self.alice, role=ProjectCollaborator.Role.EDITOR
        )
        self.p4 = Project.objects.create(
            owner=self.bob, title="Delta Community", description="Public inspiration", public=True
        )

        # Add cards so cards_count ordering is deterministic: p2 (3), p1 (1), p3 (0)
        Card.objects.create(project=self.p1, text="1", x=0, y=0, width=100, height=100, index=1)
        for i in range(3):
            Card.objects.create(project=self.p2, text=str(i), x=0, y=0, width=100, height=100, index=i)

    def test_search_scope_and_ordering(self):
        self.client.force_authenticate(user=self.alice)

        # Default: plain array (backward compatible), all accessible projects (p1, p2, p3)
        res_all = self.client.get("/api/projects/")
        self.assertEqual(res_all.status_code, status.HTTP_200_OK)
        self.assertIsInstance(res_all.data, list)
        self.assertEqual({p["id"] for p in res_all.data}, {self.p1.id, self.p2.id, self.p3.id})

        # Search ?q=alpha matches p1 (title) and p3 (description), case-insensitive
        res_q = self.client.get("/api/projects/?q=ALPHA")
        self.assertEqual({p["id"] for p in res_q.data}, {self.p1.id, self.p3.id})

        # Scope filters
        res_mine = self.client.get("/api/projects/?scope=mine")
        self.assertEqual({p["id"] for p in res_mine.data}, {self.p1.id, self.p2.id})

        res_shared = self.client.get("/api/projects/?scope=shared")
        self.assertEqual([p["id"] for p in res_shared.data], [self.p3.id])

        res_public = self.client.get("/api/projects/?scope=public")
        self.assertEqual([p["id"] for p in res_public.data], [self.p1.id])

        res_private = self.client.get("/api/projects/?scope=private")
        self.assertEqual({p["id"] for p in res_private.data}, {self.p2.id, self.p3.id})

        # Ordering by title and -title
        res_title = self.client.get("/api/projects/?ordering=title")
        self.assertEqual([p["id"] for p in res_title.data], [self.p1.id, self.p2.id, self.p3.id])

        res_title_desc = self.client.get("/api/projects/?ordering=-title")
        self.assertEqual([p["id"] for p in res_title_desc.data], [self.p3.id, self.p2.id, self.p1.id])

        # Ordering by cards_count and -cards_count
        res_cards_desc = self.client.get("/api/projects/?ordering=-cards_count")
        self.assertEqual([p["id"] for p in res_cards_desc.data], [self.p2.id, self.p1.id, self.p3.id])

        res_cards_asc = self.client.get("/api/projects/?ordering=cards_count")
        self.assertEqual([p["id"] for p in res_cards_asc.data], [self.p3.id, self.p1.id, self.p2.id])

    def test_optional_pagination_and_public_projects_discovery(self):
        self.client.force_authenticate(user=self.alice)
        res_page = self.client.get("/api/projects/?ordering=title&page=1&page_size=2")
        self.assertEqual(res_page.status_code, status.HTTP_200_OK)
        self.assertEqual(res_page.data["count"], 3)
        self.assertEqual(len(res_page.data["results"]), 2)
        self.assertIsNotNone(res_page.data["next"])
        self.assertEqual([p["id"] for p in res_page.data["results"]], [self.p1.id, self.p2.id])

        # Public discovery endpoint works anonymously and never exposes collab_token
        self.client.force_authenticate(user=None)
        res_pub = self.client.get("/api/projects/public/?ordering=title")
        self.assertEqual(res_pub.status_code, status.HTTP_200_OK)
        self.assertIsInstance(res_pub.data, list)
        self.assertEqual([p["id"] for p in res_pub.data], [self.p1.id, self.p4.id])
        for item in res_pub.data:
            self.assertNotIn("collab_token", item)
            self.assertNotIn("collaborators", item)
            self.assertNotIn("collaborator_roles", item)

        # Public discovery search + pagination
        res_pub_page = self.client.get("/api/projects/public/?q=inspiration&page=1&page_size=10")
        self.assertEqual(res_pub_page.status_code, status.HTTP_200_OK)
        self.assertEqual(res_pub_page.data["count"], 1)
        self.assertEqual(res_pub_page.data["results"][0]["id"], self.p4.id)


class CollaborativeAccessControlTests(APITestCase):
    """Ticket #99: viewer/editor roles, my_role, share_enabled/collab_enabled, token rotation."""

    def setUp(self):
        self.owner = User.objects.create_user(
            username="acl_owner", email="acl_owner@example.com", password="StrongPassword!2026"
        )
        self.editor = User.objects.create_user(
            username="acl_editor", email="acl_editor@example.com", password="StrongPassword!2026"
        )
        self.viewer = User.objects.create_user(
            username="acl_viewer", email="acl_viewer@example.com", password="StrongPassword!2026"
        )
        self.project = Project.objects.create(owner=self.owner, title="ACL Board")
        self.c1 = Card.objects.create(
            project=self.project, text="C1", x=0, y=0, width=100, height=100, index=1
        )
        self.c2 = Card.objects.create(
            project=self.project, text="C2", x=120, y=0, width=100, height=100, index=2
        )
        self.wire = Wire.objects.create(
            project=self.project, fromId=self.c1.id, fromSide="e", toId=self.c2.id, toSide="w"
        )

    def test_collaborator_roles_crud_and_my_role(self):
        self.client.force_authenticate(user=self.owner)
        res = self.client.patch(
            f"/api/projects/{self.project.id}/",
            {
                "collaborator_roles": [
                    {"user_id": self.editor.id, "role": "editor"},
                    {"user_id": self.viewer.id, "role": "viewer"},
                ]
            },
            format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        self.assertEqual(res.data["my_role"], "owner")
        self.assertTrue(res.data["share_enabled"])
        self.assertTrue(res.data["collab_enabled"])
        roles_by_id = {c["id"]: c["role"] for c in res.data["collaborators"]}
        self.assertEqual(roles_by_id, {self.editor.id: "editor", self.viewer.id: "viewer"})

        # Check my_role for editor & viewer
        self.client.force_authenticate(user=self.editor)
        res_ed = self.client.get(f"/api/projects/{self.project.id}/")
        self.assertEqual(res_ed.data["my_role"], "editor")

        self.client.force_authenticate(user=self.viewer)
        res_vw = self.client.get(f"/api/projects/{self.project.id}/")
        self.assertEqual(res_vw.data["my_role"], "viewer")

        # Backward compatible collaborator_ids preserves existing roles
        self.client.force_authenticate(user=self.owner)
        res_ids = self.client.patch(
            f"/api/projects/{self.project.id}/",
            {"collaborator_ids": [self.viewer.id]},
            format="json",
        )
        self.assertEqual(res_ids.status_code, status.HTTP_200_OK)
        self.assertEqual(
            [(c["id"], c["role"]) for c in res_ids.data["collaborators"]],
            [(self.viewer.id, "viewer")],
        )

    def test_viewer_gets_403_on_all_rest_mutations_but_can_read(self):
        ProjectCollaborator.objects.create(
            project=self.project, user=self.viewer, role=ProjectCollaborator.Role.VIEWER
        )
        self.client.force_authenticate(user=self.viewer)

        # Reads succeed
        self.assertEqual(self.client.get(f"/api/projects/{self.project.id}/").status_code, 200)
        self.assertEqual(self.client.get(f"/api/cards/?project={self.project.id}").status_code, 200)
        self.assertEqual(self.client.get(f"/api/wires/?project={self.project.id}").status_code, 200)

        # Mutations all return 403
        self.assertEqual(
            self.client.patch(f"/api/projects/{self.project.id}/", {"title": "Hacked"}, format="json").status_code,
            status.HTTP_403_FORBIDDEN,
        )
        self.assertEqual(
            self.client.delete(f"/api/projects/{self.project.id}/").status_code,
            status.HTTP_403_FORBIDDEN,
        )
        self.assertEqual(
            self.client.post(
                "/api/cards/",
                {"project": self.project.id, "text": "Nope", "x": 0, "y": 0, "width": 100, "height": 100, "index": 3},
                format="json",
            ).status_code,
            status.HTTP_403_FORBIDDEN,
        )
        self.assertEqual(
            self.client.patch(f"/api/cards/{self.c1.id}/", {"text": "Nope"}, format="json").status_code,
            status.HTTP_403_FORBIDDEN,
        )
        self.assertEqual(
            self.client.delete(f"/api/cards/{self.c1.id}/").status_code,
            status.HTTP_403_FORBIDDEN,
        )
        self.assertEqual(
            self.client.patch(
                "/api/cards/bulk/",
                {"updates": [{"id": self.c1.id, "x": 50.0}]},
                format="json",
            ).status_code,
            status.HTTP_403_FORBIDDEN,
        )
        self.assertEqual(
            self.client.post(
                "/api/wires/",
                {"project": self.project.id, "fromId": self.c1.id, "fromSide": "s", "toId": self.c2.id, "toSide": "n"},
                format="json",
            ).status_code,
            status.HTTP_403_FORBIDDEN,
        )
        self.assertEqual(
            self.client.patch(f"/api/wires/{self.wire.id}/", {"label": "Nope"}, format="json").status_code,
            status.HTTP_403_FORBIDDEN,
        )
        self.assertEqual(
            self.client.delete(f"/api/wires/{self.wire.id}/").status_code,
            status.HTTP_403_FORBIDDEN,
        )

    def test_share_token_rotation_and_share_enabled_toggle(self):
        ProjectCollaborator.objects.create(
            project=self.project, user=self.editor, role=ProjectCollaborator.Role.EDITOR
        )
        old_share_token = str(self.project.share_token)

        # Non-owner cannot rotate share token or toggle share_enabled
        self.client.force_authenticate(user=self.editor)
        self.assertEqual(
            self.client.post(f"/api/projects/{self.project.id}/rotate-share-token/").status_code,
            status.HTTP_403_FORBIDDEN,
        )
        self.assertEqual(
            self.client.patch(
                f"/api/projects/{self.project.id}/", {"share_enabled": False}, format="json"
            ).status_code,
            status.HTTP_403_FORBIDDEN,
        )

        # Owner rotates share token
        self.client.force_authenticate(user=self.owner)
        res_rot = self.client.post(f"/api/projects/{self.project.id}/rotate-share-token/")
        self.assertEqual(res_rot.status_code, status.HTTP_200_OK)
        new_share_token = str(res_rot.data["share_token"])
        self.assertNotEqual(old_share_token, new_share_token)

        # Old share URL 404, new share URL 200
        self.client.force_authenticate(user=None)
        self.assertEqual(self.client.get(f"/api/shared/{old_share_token}/").status_code, 404)
        self.assertEqual(self.client.get(f"/api/shared/{new_share_token}/").status_code, 200)

        # Disable share_enabled -> 403 on detail and clone
        self.client.force_authenticate(user=self.owner)
        self.client.patch(
            f"/api/projects/{self.project.id}/", {"share_enabled": False}, format="json"
        )
        self.client.force_authenticate(user=None)
        self.assertEqual(self.client.get(f"/api/shared/{new_share_token}/").status_code, 403)
        self.client.force_authenticate(user=self.editor)
        self.assertEqual(
            self.client.post(f"/api/shared/{new_share_token}/clone/", {}, format="json").status_code,
            403,
        )

    def test_collab_enabled_false_rejects_collab_detail_and_header(self):
        token = str(self.project.collab_token)
        self.client.force_authenticate(user=self.owner)
        self.client.patch(
            f"/api/projects/{self.project.id}/", {"collab_enabled": False}, format="json"
        )
        self.client.force_authenticate(user=None)
        self.assertEqual(self.client.get(f"/api/collab/{token}/").status_code, 403)
        self.assertEqual(
            self.client.patch(
                f"/api/cards/{self.c1.id}/",
                {"text": "Blocked"},
                format="json",
                HTTP_X_COLLAB_TOKEN=token,
            ).status_code,
            status.HTTP_401_UNAUTHORIZED,
        )


class CollabV2AndRevocationWebsocketTests(TransactionTestCase):
    """Tickets #99 & #100: collab token rotation/revocation WS disconnect, viewer WS guard, selection_change & viewport_change."""

    def test_rotate_collab_token_and_disable_collab_disconnects_ws_clients(self):
        from rest_framework.test import APIClient

        owner = User.objects.create_user(
            username="ws_rot_owner", email="ws_rot@example.com", password="StrongPassword!2026"
        )
        project = Project.objects.create(owner=owner, title="Revocable Board")
        old_token = str(project.collab_token)
        api_client = APIClient()
        api_client.force_authenticate(user=owner)

        async def scenario():
            headers = [(b"origin", b"http://localhost:5173")]
            peer = WebsocketCommunicator(
                asgi_application,
                f"/ws/collab/{old_token}/?name=Guest",
                headers=headers,
            )
            self.assertTrue((await peer.connect())[0])
            await peer.receive_json_from()  # presence

            # Rotate collab token -> active client receives collab_revoked and disconnects
            res_rot = await sync_to_async(api_client.post)(
                f"/api/projects/{project.id}/rotate-collab-token/"
            )
            self.assertEqual(res_rot.status_code, status.HTTP_200_OK)
            new_token = str(res_rot.data["collab_token"])
            self.assertNotEqual(old_token, new_token)

            revoked_msg = await peer.receive_json_from()
            self.assertEqual(revoked_msg["type"], "collab_revoked")
            self.assertEqual(revoked_msg["payload"]["reason"], "token_rotated")
            close_frame = await peer.receive_output(timeout=1)
            self.assertEqual(close_frame["type"], "websocket.close")
            self.assertEqual(close_frame["code"], 4403)

            # Reconnect with new token works
            peer2 = WebsocketCommunicator(
                asgi_application,
                f"/ws/collab/{new_token}/?name=Guest2",
                headers=headers,
            )
            self.assertTrue((await peer2.connect())[0])
            await peer2.receive_json_from()  # presence

            # Setting collab_enabled=False broadcasts collab_revoked and disconnects
            res_disable = await sync_to_async(api_client.patch)(
                f"/api/projects/{project.id}/",
                {"collab_enabled": False},
                format="json",
            )
            self.assertEqual(res_disable.status_code, status.HTTP_200_OK)
            revoked2 = await peer2.receive_json_from()
            self.assertEqual(revoked2["type"], "collab_revoked")
            self.assertEqual(revoked2["payload"]["reason"], "collab_disabled")
            close_frame2 = await peer2.receive_output(timeout=1)
            self.assertEqual(close_frame2["type"], "websocket.close")
            self.assertEqual(close_frame2["code"], 4403)

            # New connection rejected while collab_enabled=False
            rejected = WebsocketCommunicator(
                asgi_application,
                f"/ws/collab/{new_token}/?name=Blocked",
                headers=headers,
            )
            connected, close_code = await rejected.connect()
            self.assertFalse(connected)
            self.assertEqual(close_code, 4403)

        async_to_sync(scenario)()

    def test_selection_change_viewport_change_and_viewer_ws_permissions(self):
        from rest_framework_simplejwt.tokens import AccessToken

        owner = User.objects.create_user(
            username="ws_v2_owner", email="ws_v2_owner@example.com", password="StrongPassword!2026"
        )
        viewer = User.objects.create_user(
            username="ws_v2_viewer", email="ws_v2_viewer@example.com", password="StrongPassword!2026"
        )
        project = Project.objects.create(owner=owner, title="Collab v2 Board")
        ProjectCollaborator.objects.create(
            project=project, user=viewer, role=ProjectCollaborator.Role.VIEWER
        )
        viewer_jwt = str(AccessToken.for_user(viewer))

        async def scenario():
            headers = [(b"origin", b"http://localhost:5173")]
            alice = WebsocketCommunicator(
                asgi_application,
                f"/ws/collab/{project.collab_token}/?name=Alice",
                headers=headers,
            )
            bob_viewer = WebsocketCommunicator(
                asgi_application,
                f"/ws/collab/{project.collab_token}/?name=BobViewer&token={viewer_jwt}",
                headers=headers,
            )
            self.assertTrue((await alice.connect())[0])
            await alice.receive_json_from()
            self.assertTrue((await bob_viewer.connect())[0])
            await alice.receive_json_from()
            await bob_viewer.receive_json_from()

            # Editor sends valid selection_change -> viewer receives it
            await alice.send_json_to(
                {"type": "selection_change", "cardIds": [1, 2, 3], "editingCardId": 2}
            )
            sel_msg = await bob_viewer.receive_json_from()
            self.assertEqual(sel_msg["type"], "selection_change")
            self.assertEqual(sel_msg["payload"]["name"], "Alice")
            self.assertEqual(sel_msg["payload"]["cardIds"], [1, 2, 3])
            self.assertEqual(sel_msg["payload"]["editingCardId"], 2)
            self.assertIn("sender_channel", sel_msg["payload"])
            self.assertIn("color", sel_msg["payload"])

            # Invalid selection_change payloads are ignored (>200 items, bools, strings)
            await alice.send_json_to(
                {"type": "selection_change", "cardIds": list(range(201)), "editingCardId": None}
            )
            await alice.send_json_to(
                {"type": "selection_change", "cardIds": [True], "editingCardId": None}
            )
            await alice.send_json_to(
                {"type": "selection_change", "cardIds": [1], "editingCardId": "bad"}
            )
            self.assertTrue(await bob_viewer.receive_nothing(timeout=0.1))

            # Viewer sends selection_change with editingCardId -> editingCardId stripped to None
            await bob_viewer.send_json_to(
                {"type": "selection_change", "cardIds": [1], "editingCardId": 1}
            )
            vw_sel = await alice.receive_json_from()
            self.assertEqual(vw_sel["type"], "selection_change")
            self.assertEqual(vw_sel["payload"]["cardIds"], [1])
            self.assertIsNone(vw_sel["payload"]["editingCardId"])

            # Viewer can send viewport_change; rapid second viewport_change is throttled
            await bob_viewer.send_json_to(
                {"type": "viewport_change", "x": 120.5, "y": -40, "zoom": 1.25}
            )
            await bob_viewer.send_json_to(
                {"type": "viewport_change", "x": 999, "y": 999, "zoom": 2.0}
            )
            vp_msg = await alice.receive_json_from()
            self.assertEqual(vp_msg["type"], "viewport_change")
            self.assertEqual(vp_msg["payload"]["x"], 120.5)
            self.assertEqual(vp_msg["payload"]["y"], -40.0)
            self.assertEqual(vp_msg["payload"]["zoom"], 1.25)
            self.assertIn("sender_channel", vp_msg["payload"])
            self.assertTrue(await alice.receive_nothing(timeout=0.04))

            # Invalid viewport_change (zoom <= 0 or bool) ignored
            await alice.send_json_to(
                {"type": "viewport_change", "x": 0, "y": 0, "zoom": 0}
            )
            await alice.send_json_to(
                {"type": "viewport_change", "x": True, "y": 0, "zoom": 1}
            )
            self.assertTrue(await bob_viewer.receive_nothing(timeout=0.1))

            # Viewer attempting WS mutation event receives error and does not broadcast
            await bob_viewer.send_json_to({"type": "card_update", "id": 1, "text": "Hack"})
            err_msg = await bob_viewer.receive_json_from()
            self.assertEqual(err_msg["type"], "error")
            self.assertTrue(await alice.receive_nothing(timeout=0.1))

            await alice.disconnect()
            await bob_viewer.disconnect()

        async_to_sync(scenario)()


class CardShapeAndFrameTests(APITestCase):
    """Tests for #103 (Card diagram shapes) and #104 (Frames / Visual Groups)."""

    def setUp(self):
        self.owner = User.objects.create_user(
            username="shape_owner", email="shape_owner@example.com", password="StrongPassword!2026"
        )
        self.other = User.objects.create_user(
            username="shape_other", email="shape_other@example.com", password="StrongPassword!2026"
        )
        self.project = Project.objects.create(
            owner=self.owner, title="Diagram Board", public=True
        )

    def test_card_shapes_crud_preview_and_clone(self):
        self.client.force_authenticate(user=self.owner)

        # Default shape is 'rect'
        res_default = self.client.post(
            "/api/cards/",
            {
                "project": self.project.id,
                "text": "Default Rect",
                "x": 0,
                "y": 0,
                "width": 160,
                "height": 90,
                "index": 1,
            },
            format="json",
        )
        self.assertEqual(res_default.status_code, status.HTTP_201_CREATED)
        self.assertEqual(res_default.data["shape"], "rect")

        # Create diamond, pill, circle shapes
        for idx, shape in enumerate(("diamond", "pill", "circle"), start=2):
            res = self.client.post(
                "/api/cards/",
                {
                    "project": self.project.id,
                    "text": f"Shape {shape}",
                    "shape": shape,
                    "x": idx * 100,
                    "y": 50,
                    "width": 140,
                    "height": 140,
                    "index": idx,
                },
                format="json",
            )
            self.assertEqual(res.status_code, status.HTTP_201_CREATED)
            self.assertEqual(res.data["shape"], shape)

        # Reject invalid shape
        res_invalid = self.client.post(
            "/api/cards/",
            {
                "project": self.project.id,
                "text": "Bad",
                "shape": "hexagon",
                "x": 0,
                "y": 0,
                "width": 100,
                "height": 100,
                "index": 10,
            },
            format="json",
        )
        self.assertEqual(res_invalid.status_code, status.HTTP_400_BAD_REQUEST)

        # Preview cards include shape
        res_proj = self.client.get(f"/api/projects/{self.project.id}/")
        self.assertEqual(res_proj.status_code, status.HTTP_200_OK)
        shapes_in_preview = [c["shape"] for c in res_proj.data["preview_cards"]]
        self.assertEqual(shapes_in_preview, ["rect", "diamond", "pill", "circle"])

        # Clone preserves shapes (default copy)
        self.client.force_authenticate(user=self.other)
        res_copy = self.client.post(f"/api/projects/{self.project.id}/copy/")
        self.assertEqual(res_copy.status_code, status.HTTP_201_CREATED)
        copied_shapes = sorted(c["shape"] for c in res_copy.data["cards"])
        self.assertEqual(copied_shapes, ["circle", "diamond", "pill", "rect"])

        # Shared clone with override cards preserves shape & rejects invalid shape
        res_override = self.client.post(
            f"/api/shared/{self.project.share_token}/clone/",
            {
                "title": "Override Shapes",
                "cards": [
                    {
                        "id": 999,
                        "card_type": "text",
                        "shape": "diamond",
                        "text": "Decision",
                        "x": 10,
                        "y": 20,
                        "width": 150,
                        "height": 150,
                        "index": 1,
                    }
                ],
                "wires": [],
            },
            format="json",
        )
        self.assertEqual(res_override.status_code, status.HTTP_201_CREATED)
        self.assertEqual(res_override.data["cards"][0]["shape"], "diamond")

        res_override_bad = self.client.post(
            f"/api/shared/{self.project.share_token}/clone/",
            {
                "cards": [
                    {
                        "card_type": "text",
                        "shape": "star",
                        "text": "Invalid",
                        "x": 0,
                        "y": 0,
                        "width": 100,
                        "height": 100,
                        "index": 1,
                    }
                ],
            },
            format="json",
        )
        self.assertEqual(res_override_bad.status_code, status.HTTP_400_BAD_REQUEST)

    def test_frame_card_type_preview_and_clone(self):
        self.client.force_authenticate(user=self.owner)
        res_frame = self.client.post(
            "/api/cards/",
            {
                "project": self.project.id,
                "card_type": "frame",
                "text": "Phase 1 — Discovery",
                "background_color": "rgba(99, 102, 241, 0.12)",
                "border_color": "#6366f1",
                "x": -50,
                "y": -30,
                "width": 600,
                "height": 400,
                "index": -10,
            },
            format="json",
        )
        self.assertEqual(res_frame.status_code, status.HTTP_201_CREATED)
        self.assertEqual(res_frame.data["card_type"], "frame")
        self.assertEqual(res_frame.data["text"], "Phase 1 — Discovery")
        self.assertEqual(res_frame.data["background_color"], "rgba(99, 102, 241, 0.12)")
        self.assertEqual(res_frame.data["index"], -10)

        # Exposed in preview_cards
        res_proj = self.client.get(f"/api/projects/{self.project.id}/")
        self.assertEqual(res_proj.status_code, status.HTTP_200_OK)
        self.assertEqual(res_proj.data["preview_cards"][0]["card_type"], "frame")
        self.assertEqual(res_proj.data["preview_cards"][0]["index"], -10)

        # Preserved in clone
        self.client.force_authenticate(user=self.other)
        res_copy = self.client.post(f"/api/projects/{self.project.id}/copy/")
        self.assertEqual(res_copy.status_code, status.HTTP_201_CREATED)
        self.assertEqual(res_copy.data["cards"][0]["card_type"], "frame")
        self.assertEqual(res_copy.data["cards"][0]["background_color"], "rgba(99, 102, 241, 0.12)")


class ProjectSnapshotTests(APITestCase):
    """Tests for #107 (Version History / Snapshots with preview & restore)."""

    def setUp(self):
        self.owner = User.objects.create_user(
            username="snap_owner", email="snap_owner@example.com", password="StrongPassword!2026"
        )
        self.editor = User.objects.create_user(
            username="snap_editor", email="snap_editor@example.com", password="StrongPassword!2026"
        )
        self.viewer = User.objects.create_user(
            username="snap_viewer", email="snap_viewer@example.com", password="StrongPassword!2026"
        )
        self.stranger = User.objects.create_user(
            username="snap_stranger", email="snap_stranger@example.com", password="StrongPassword!2026"
        )
        self.project = Project.objects.create(
            owner=self.owner,
            title="Original Board",
            theme="junie",
            background_color="#ffffff",
            background_pattern="dots",
            wire_color="#6366f1",
            wire_style="curved",
        )
        ProjectCollaborator.objects.create(
            project=self.project, user=self.editor, role=ProjectCollaborator.Role.EDITOR
        )
        ProjectCollaborator.objects.create(
            project=self.project, user=self.viewer, role=ProjectCollaborator.Role.VIEWER
        )
        self.card_a = Card.objects.create(
            project=self.project,
            card_type=Card.CardType.TEXT,
            shape=Card.CardShape.DIAMOND,
            text="Card A",
            x=10,
            y=20,
            width=150,
            height=100,
            index=1,
        )
        self.card_b = Card.objects.create(
            project=self.project,
            card_type=Card.CardType.FRAME,
            shape=Card.CardShape.RECT,
            text="Group Frame",
            x=0,
            y=0,
            width=500,
            height=400,
            index=-5,
        )
        self.wire_ab = Wire.objects.create(
            project=self.project,
            fromId=self.card_a.id,
            fromSide="e",
            toId=self.card_b.id,
            toSide="w",
            label="connects",
            arrow_mode="both",
        )

    def test_snapshot_permissions_and_listing(self):
        # Unauthenticated -> 401
        res_anon = self.client.get(f"/api/projects/{self.project.id}/snapshots/")
        self.assertEqual(res_anon.status_code, status.HTTP_401_UNAUTHORIZED)

        # Stranger -> 404
        self.client.force_authenticate(user=self.stranger)
        res_stranger = self.client.get(f"/api/projects/{self.project.id}/snapshots/")
        self.assertEqual(res_stranger.status_code, status.HTTP_404_NOT_FOUND)

        # Viewer cannot create -> 403
        self.client.force_authenticate(user=self.viewer)
        res_viewer_create = self.client.post(
            f"/api/projects/{self.project.id}/snapshots/",
            {"label": "Nope"},
            format="json",
        )
        self.assertEqual(res_viewer_create.status_code, status.HTTP_403_FORBIDDEN)

        # Owner creates named snapshot
        self.client.force_authenticate(user=self.owner)
        res_snap1 = self.client.post(
            f"/api/projects/{self.project.id}/snapshots/",
            {"label": "v1 initial"},
            format="json",
        )
        self.assertEqual(res_snap1.status_code, status.HTTP_201_CREATED)
        self.assertEqual(res_snap1.data["label"], "v1 initial")
        self.assertFalse(res_snap1.data["is_auto"])
        self.assertEqual(res_snap1.data["created_by_info"]["username"], "snap_owner")
        self.assertEqual(res_snap1.data["cards_count"], 2)
        self.assertEqual(res_snap1.data["wires_count"], 1)
        self.assertEqual(len(res_snap1.data["preview_cards"]), 2)
        self.assertEqual(res_snap1.data["preview_cards"][0]["card_type"], "frame")
        self.assertEqual(res_snap1.data["preview_cards"][1]["shape"], "diamond")
        self.assertEqual(len(res_snap1.data["preview_wires"]), 1)

        # Editor creates a second snapshot
        self.client.force_authenticate(user=self.editor)
        res_snap2 = self.client.post(
            f"/api/projects/{self.project.id}/snapshots/",
            {"label": "v2 editor"},
            format="json",
        )
        self.assertEqual(res_snap2.status_code, status.HTTP_201_CREATED)

        # Viewer can list snapshots newest first
        self.client.force_authenticate(user=self.viewer)
        res_list = self.client.get(f"/api/projects/{self.project.id}/snapshots/")
        self.assertEqual(res_list.status_code, status.HTTP_200_OK)
        self.assertEqual(len(res_list.data), 2)
        self.assertEqual(res_list.data[0]["label"], "v2 editor")
        self.assertEqual(res_list.data[1]["label"], "v1 initial")

    def test_snapshot_restore_auto_backup_wire_remapping_and_ws_broadcast(self):
        from quickstart.models import ProjectSnapshot

        self.client.force_authenticate(user=self.owner)
        res_snap = self.client.post(
            f"/api/projects/{self.project.id}/snapshots/",
            {"label": "Good state"},
            format="json",
        )
        self.assertEqual(res_snap.status_code, status.HTTP_201_CREATED)
        snap_id = res_snap.data["id"]
        old_card_ids = {self.card_a.id, self.card_b.id}

        # Mutate the project significantly after snapshot
        self.project.title = "Corrupted Board"
        self.project.theme = "dark"
        self.project.background_pattern = "grid"
        self.project.save()
        Wire.objects.filter(project=self.project).delete()
        Card.objects.filter(project=self.project).delete()
        Card.objects.create(
            project=self.project, text="Temporary Card", x=500, y=500, width=100, height=100, index=99
        )

        # Viewer cannot restore -> 403
        self.client.force_authenticate(user=self.viewer)
        res_viewer_restore = self.client.post(
            f"/api/projects/{self.project.id}/snapshots/{snap_id}/restore/"
        )
        self.assertEqual(res_viewer_restore.status_code, status.HTTP_403_FORBIDDEN)

        # Editor restores snapshot & triggers WS project_restored broadcast
        self.client.force_authenticate(user=self.editor)
        with patch("quickstart.views.broadcast_project_event") as mock_broadcast:
            res_restore = self.client.post(
                f"/api/projects/{self.project.id}/snapshots/{snap_id}/restore/"
            )
        self.assertEqual(res_restore.status_code, status.HTTP_200_OK)

        # Verify project styles restored
        self.project.refresh_from_db()
        self.assertEqual(self.project.title, "Original Board")
        self.assertEqual(self.project.theme, "junie")
        self.assertEqual(self.project.background_pattern, "dots")

        # Verify cards restored with new IDs and preserved shapes/types
        restored_cards = list(self.project.cards.all().order_by("index"))
        self.assertEqual(len(restored_cards), 2)
        new_card_ids = {c.id for c in restored_cards}
        self.assertTrue(old_card_ids.isdisjoint(new_card_ids))
        self.assertEqual(restored_cards[0].card_type, Card.CardType.FRAME)
        self.assertEqual(restored_cards[1].shape, Card.CardShape.DIAMOND)

        # Verify wire card IDs were remapped cleanly to the new card IDs
        restored_wires = list(self.project.wires.all())
        self.assertEqual(len(restored_wires), 1)
        wire = restored_wires[0]
        self.assertEqual(wire.fromId, restored_cards[1].id)
        self.assertEqual(wire.toId, restored_cards[0].id)
        self.assertEqual(wire.label, "connects")
        self.assertEqual(wire.arrow_mode, "both")

        # Verify automatic backup of the pre-restore state was created BEFORE restore
        backup = ProjectSnapshot.objects.get(pk=res_restore.data["backup_snapshot_id"])
        self.assertTrue(backup.is_auto)
        self.assertEqual(backup.label, "Auto-backup before restore")
        self.assertEqual(backup.data_json["project"]["title"], "Corrupted Board")
        self.assertEqual(len(backup.data_json["cards"]), 1)
        self.assertEqual(backup.data_json["cards"][0]["text"], "Temporary Card")

        # Verify WS broadcast
        mock_broadcast.assert_called_once()
        _, event_type, payload = mock_broadcast.call_args[0]
        self.assertEqual(event_type, "project_restored")
        self.assertEqual(payload["snapshot_id"], snap_id)
        self.assertEqual(payload["backup_snapshot_id"], backup.id)

    def test_auto_snapshot_retention_keeps_30_and_preserves_named(self):
        from quickstart.models import ProjectSnapshot

        self.client.force_authenticate(user=self.owner)
        # Create 3 named snapshots
        for i in range(3):
            res = self.client.post(
                f"/api/projects/{self.project.id}/snapshots/",
                {"label": f"Named {i}", "is_auto": False},
                format="json",
            )
            self.assertEqual(res.status_code, status.HTTP_201_CREATED)

        # Create 35 auto snapshots
        auto_ids = []
        for i in range(35):
            res = self.client.post(
                f"/api/projects/{self.project.id}/snapshots/",
                {"label": f"Auto {i}", "is_auto": True},
                format="json",
            )
            self.assertEqual(res.status_code, status.HTTP_201_CREATED)
            auto_ids.append(res.data["id"])

        remaining_auto = list(
            ProjectSnapshot.objects.filter(project=self.project, is_auto=True)
            .order_by("id")
            .values_list("id", flat=True)
        )
        remaining_named = ProjectSnapshot.objects.filter(
            project=self.project, is_auto=False
        ).count()

        self.assertEqual(len(remaining_auto), 30)
        self.assertEqual(remaining_auto, auto_ids[-30:])
        self.assertEqual(remaining_named, 3)


class CardCommentAndReactionTests(APITestCase):
    """Tests for #108 (Card Comments & Lightweight Emoji Reactions)."""

    def setUp(self):
        self.owner = User.objects.create_user(
            username="comm_owner", email="comm_owner@example.com", password="StrongPassword!2026"
        )
        self.editor = User.objects.create_user(
            username="comm_editor", email="comm_editor@example.com", password="StrongPassword!2026"
        )
        self.viewer = User.objects.create_user(
            username="comm_viewer", email="comm_viewer@example.com", password="StrongPassword!2026"
        )
        self.viewer2 = User.objects.create_user(
            username="comm_viewer2", email="comm_viewer2@example.com", password="StrongPassword!2026"
        )
        self.stranger = User.objects.create_user(
            username="comm_stranger", email="comm_stranger@example.com", password="StrongPassword!2026"
        )
        self.project = Project.objects.create(owner=self.owner, title="Collab Comments Board")
        ProjectCollaborator.objects.create(
            project=self.project, user=self.editor, role=ProjectCollaborator.Role.EDITOR
        )
        ProjectCollaborator.objects.create(
            project=self.project, user=self.viewer, role=ProjectCollaborator.Role.VIEWER
        )
        ProjectCollaborator.objects.create(
            project=self.project, user=self.viewer2, role=ProjectCollaborator.Role.VIEWER
        )
        self.card = Card.objects.create(
            project=self.project, text="Target Card", x=0, y=0, width=160, height=100, index=1
        )

    def test_comments_crud_resolve_permissions_and_ws_broadcasts(self):
        # Unauthenticated cannot create -> 401
        res_unauth = self.client.post(
            f"/api/cards/{self.card.id}/comments/", {"content": "Anon"}, format="json"
        )
        self.assertEqual(res_unauth.status_code, status.HTTP_401_UNAUTHORIZED)

        # Stranger gets 404
        self.client.force_authenticate(user=self.stranger)
        self.assertEqual(
            self.client.get(f"/api/cards/{self.card.id}/comments/").status_code,
            status.HTTP_404_NOT_FOUND,
        )

        # Authenticated viewer can create a comment -> broadcasts comment_created
        self.client.force_authenticate(user=self.viewer)
        with patch("quickstart.views.broadcast_project_event") as mock_bc:
            res_c1 = self.client.post(
                f"/api/cards/{self.card.id}/comments/",
                {"content": "  Looks great!  "},
                format="json",
            )
        self.assertEqual(res_c1.status_code, status.HTTP_201_CREATED)
        self.assertEqual(res_c1.data["content"], "Looks great!")
        self.assertEqual(res_c1.data["author_info"], {"id": self.viewer.id, "username": "comm_viewer"})
        self.assertFalse(res_c1.data["resolved"])
        mock_bc.assert_called_once()
        self.assertEqual(mock_bc.call_args[0][1], "comment_created")
        c1_id = res_c1.data["id"]

        # Empty comment rejected -> 400
        res_empty = self.client.post(
            f"/api/cards/{self.card.id}/comments/", {"content": "   "}, format="json"
        )
        self.assertEqual(res_empty.status_code, status.HTTP_400_BAD_REQUEST)

        # Editor creates second comment
        self.client.force_authenticate(user=self.editor)
        res_c2 = self.client.post(
            f"/api/cards/{self.card.id}/comments/",
            {"content": "Second note"},
            format="json",
        )
        self.assertEqual(res_c2.status_code, status.HTTP_201_CREATED)
        c2_id = res_c2.data["id"]

        # List comments ordered by created_at (also works with X-Collab-Token)
        self.client.force_authenticate(user=None)
        res_list = self.client.get(
            f"/api/cards/{self.card.id}/comments/",
            HTTP_X_COLLAB_TOKEN=str(self.project.collab_token),
        )
        self.assertEqual(res_list.status_code, status.HTTP_200_OK)
        self.assertEqual([c["id"] for c in res_list.data], [c1_id, c2_id])

        # CardSerializer reports unresolved_comments_count == 2
        self.client.force_authenticate(user=self.owner)
        res_card = self.client.get(f"/api/cards/{self.card.id}/")
        self.assertEqual(res_card.status_code, status.HTTP_200_OK)
        self.assertEqual(res_card.data["unresolved_comments_count"], 2)

        # Another viewer (not author/editor/owner) cannot resolve c1 -> 403
        self.client.force_authenticate(user=self.viewer2)
        res_forbid_resolve = self.client.post(
            f"/api/cards/{self.card.id}/comments/{c1_id}/resolve/"
        )
        self.assertEqual(res_forbid_resolve.status_code, status.HTTP_403_FORBIDDEN)

        # Editor can resolve c1 (default True) -> broadcasts comment_resolved
        self.client.force_authenticate(user=self.editor)
        with patch("quickstart.views.broadcast_project_event") as mock_bc:
            res_resolve = self.client.post(
                f"/api/cards/{self.card.id}/comments/{c1_id}/resolve/"
            )
        self.assertEqual(res_resolve.status_code, status.HTTP_200_OK)
        self.assertTrue(res_resolve.data["resolved"])
        self.assertEqual(mock_bc.call_args[0][1], "comment_resolved")

        # unresolved_comments_count is now 1
        res_card = self.client.get(f"/api/cards/{self.card.id}/")
        self.assertEqual(res_card.data["unresolved_comments_count"], 1)

        # Author (viewer) can reopen c1 ({ resolved: False })
        self.client.force_authenticate(user=self.viewer)
        res_reopen = self.client.post(
            f"/api/cards/{self.card.id}/comments/{c1_id}/resolve/",
            {"resolved": False},
            format="json",
        )
        self.assertEqual(res_reopen.status_code, status.HTTP_200_OK)
        self.assertFalse(res_reopen.data["resolved"])

        # Editor (neither author nor owner) cannot delete viewer's comment -> 403
        self.client.force_authenticate(user=self.editor)
        res_forbid_del = self.client.delete(
            f"/api/cards/{self.card.id}/comments/{c1_id}/"
        )
        self.assertEqual(res_forbid_del.status_code, status.HTTP_403_FORBIDDEN)

        # Author can delete own comment -> 204 & broadcasts comment_deleted
        self.client.force_authenticate(user=self.viewer)
        with patch("quickstart.views.broadcast_project_event") as mock_bc:
            res_del_author = self.client.delete(
                f"/api/cards/{self.card.id}/comments/{c1_id}/"
            )
        self.assertEqual(res_del_author.status_code, status.HTTP_204_NO_CONTENT)
        self.assertEqual(mock_bc.call_args[0][1], "comment_deleted")

        # Project owner can delete editor's comment -> 204
        self.client.force_authenticate(user=self.owner)
        res_del_owner = self.client.delete(
            f"/api/cards/{self.card.id}/comments/{c2_id}/"
        )
        self.assertEqual(res_del_owner.status_code, status.HTTP_204_NO_CONTENT)

    def test_reactions_toggle_summary_validation_ws_and_no_n_plus_1(self):
        # Unauthenticated -> 401
        res_anon = self.client.post(
            f"/api/cards/{self.card.id}/reactions/", {"emoji": "👍"}, format="json"
        )
        self.assertEqual(res_anon.status_code, status.HTTP_401_UNAUTHORIZED)

        # Validation: empty or >16 chars rejected
        self.client.force_authenticate(user=self.owner)
        self.assertEqual(
            self.client.post(
                f"/api/cards/{self.card.id}/reactions/", {"emoji": ""}, format="json"
            ).status_code,
            status.HTTP_400_BAD_REQUEST,
        )
        self.assertEqual(
            self.client.post(
                f"/api/cards/{self.card.id}/reactions/",
                {"emoji": "x" * 17},
                format="json",
            ).status_code,
            status.HTTP_400_BAD_REQUEST,
        )

        # Owner adds 👍 -> count 1, reacted_by_me True, broadcasts reaction_toggled
        with patch("quickstart.views.broadcast_project_event") as mock_bc:
            res1 = self.client.post(
                f"/api/cards/{self.card.id}/reactions/", {"emoji": "👍"}, format="json"
            )
        self.assertEqual(res1.status_code, status.HTTP_200_OK)
        self.assertEqual(res1.data, [{"emoji": "👍", "count": 1, "reacted_by_me": True}])
        self.assertEqual(mock_bc.call_args[0][1], "reaction_toggled")

        # Viewer adds 👍 and 🔥
        self.client.force_authenticate(user=self.viewer)
        res2 = self.client.post(
            f"/api/cards/{self.card.id}/reactions/", {"emoji": "👍"}, format="json"
        )
        self.assertEqual(res2.status_code, status.HTTP_200_OK)
        self.assertEqual(res2.data, [{"emoji": "👍", "count": 2, "reacted_by_me": True}])

        res3 = self.client.post(
            f"/api/cards/{self.card.id}/reactions/", {"emoji": "🔥"}, format="json"
        )
        self.assertEqual(res3.status_code, status.HTTP_200_OK)
        self.assertEqual(
            res3.data,
            [
                {"emoji": "👍", "count": 2, "reacted_by_me": True},
                {"emoji": "🔥", "count": 1, "reacted_by_me": True},
            ],
        )

        # Owner toggles 👍 off -> count drops to 1, reacted_by_me False for owner
        self.client.force_authenticate(user=self.owner)
        res4 = self.client.post(
            f"/api/cards/{self.card.id}/reactions/", {"emoji": "👍"}, format="json"
        )
        self.assertEqual(res4.status_code, status.HTTP_200_OK)
        by_emoji = {r["emoji"]: r for r in res4.data}
        self.assertEqual(by_emoji["👍"], {"emoji": "👍", "count": 1, "reacted_by_me": False})
        self.assertEqual(by_emoji["🔥"], {"emoji": "🔥", "count": 1, "reacted_by_me": False})

        # Add multiple cards with comments & reactions and verify CardViewSet list has constant queries (no N+1)
        from quickstart.models import CardComment, CardReaction

        for i in range(6):
            c = Card.objects.create(
                project=self.project, text=f"Card {i}", x=i * 10, y=0, width=100, height=100, index=i + 2
            )
            CardComment.objects.create(card=c, author=self.owner, content=f"Note {i}")
            CardReaction.objects.create(card=c, user=self.owner, emoji="🚀")

        # 1 main query + 1 prefetch comments + 1 prefetch reactions = 3 queries regardless of 7 cards
        with self.assertNumQueries(3):
            res_cards = self.client.get(f"/api/cards/?project={self.project.id}")
        self.assertEqual(res_cards.status_code, status.HTTP_200_OK)
        self.assertEqual(len(res_cards.data), 7)

