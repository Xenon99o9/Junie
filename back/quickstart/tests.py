import io
import tempfile
from unittest.mock import patch
from asgiref.sync import async_to_sync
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
from .models import Card, Project, Wire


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

        res_wire = self.client.post(
            "/api/wires/",
            {
                "project": self.project.id,
                "fromId": 1,
                "fromSide": "n",
                "toId": 2,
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
            communicator = WebsocketCommunicator(
                asgi_application,
                f"/ws/collab/{project.collab_token}/?name=Alice",
            )
            connected, _ = await communicator.connect()
            self.assertTrue(connected)

            presence_msg = await communicator.receive_json_from()
            self.assertEqual(presence_msg["type"], "presence")
            self.assertIn("Alice", presence_msg["payload"]["participants"])

            peer = WebsocketCommunicator(
                asgi_application,
                f"/ws/collab/{project.collab_token}/?name=Bob",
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
