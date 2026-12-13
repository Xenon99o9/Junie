from django.contrib.auth.models import User
from django.urls import reverse
from rest_framework import status
from rest_framework.test import APITestCase

from .hashers import CustomSHA256Hasher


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
