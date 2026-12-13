import json
import re
from urllib import parse, request
from urllib.error import HTTPError, URLError

from django.conf import settings
from django.contrib.auth.models import User


class OAuthError(Exception):
    def __init__(self, message: str, status_code: int = 400):
        super().__init__(message)
        self.message = message
        self.status_code = status_code


def _http_json(url: str, data: dict | None = None, headers: dict | None = None) -> dict | list:
    req_headers = {"Accept": "application/json", "User-Agent": "Junie-App"}
    if headers:
        req_headers.update(headers)
    encoded_data = parse.urlencode(data).encode("utf-8") if data is not None else None
    req = request.Request(url, data=encoded_data, headers=req_headers)
    try:
        with request.urlopen(req, timeout=10) as resp:
            return json.loads(resp.read().decode("utf-8"))
    except (HTTPError, URLError, json.JSONDecodeError) as exc:
        raise OAuthError("Échec de la communication avec le fournisseur OAuth.", 502) from exc


def _generate_unique_username(preferred: str, email: str) -> str:
    base = preferred or email.split("@")[0]
    sanitized = re.sub(r"[^a-zA-Z0-9_.-]", "_", base).strip("_") or "user"
    sanitized = sanitized[:140]
    candidate = sanitized
    suffix = 1
    while User.objects.filter(username__iexact=candidate).exists():
        candidate = f"{sanitized}_{suffix}"
        suffix += 1
    return candidate


def get_or_create_oauth_user(email: str, preferred_username: str = "") -> tuple[User, bool]:
    normalized_email = (email or "").strip().lower()
    if not normalized_email:
        raise OAuthError("Aucune adresse email vérifiée retournée par le fournisseur OAuth.", 400)

    existing = User.objects.filter(email__iexact=normalized_email).first()
    if existing is not None:
        return existing, False

    username = _generate_unique_username(preferred_username, normalized_email)
    user = User(username=username, email=normalized_email)
    user.set_unusable_password()
    user.save()
    return user, True


def exchange_google_code(code: str, redirect_uri: str) -> tuple[str, str]:
    client_id = getattr(settings, "GOOGLE_OAUTH_CLIENT_ID", "")
    client_secret = getattr(settings, "GOOGLE_OAUTH_CLIENT_SECRET", "")
    if not client_id or not client_secret:
        raise OAuthError("OAuth Google n'est pas configuré sur le serveur.", 503)

    token_data = _http_json(
        "https://oauth2.googleapis.com/token",
        data={
            "code": code,
            "client_id": client_id,
            "client_secret": client_secret,
            "redirect_uri": redirect_uri,
            "grant_type": "authorization_code",
        },
    )
    if not isinstance(token_data, dict) or not token_data.get("access_token"):
        raise OAuthError("Code Google invalide ou expiré.", 400)

    userinfo = _http_json(
        "https://www.googleapis.com/oauth2/v3/userinfo",
        headers={"Authorization": f"Bearer {token_data['access_token']}"},
    )
    if not isinstance(userinfo, dict) or not userinfo.get("email"):
        raise OAuthError("Impossible de récupérer l'email Google.", 400)

    return userinfo["email"], userinfo.get("name") or userinfo["email"].split("@")[0]


def exchange_github_code(code: str, redirect_uri: str) -> tuple[str, str]:
    client_id = getattr(settings, "GITHUB_OAUTH_CLIENT_ID", "")
    client_secret = getattr(settings, "GITHUB_OAUTH_CLIENT_SECRET", "")
    if not client_id or not client_secret:
        raise OAuthError("OAuth GitHub n'est pas configuré sur le serveur.", 503)

    token_data = _http_json(
        "https://github.com/login/oauth/access_token",
        data={
            "code": code,
            "client_id": client_id,
            "client_secret": client_secret,
            "redirect_uri": redirect_uri,
        },
    )
    if not isinstance(token_data, dict) or not token_data.get("access_token"):
        raise OAuthError("Code GitHub invalide ou expiré.", 400)

    auth_headers = {"Authorization": f"Bearer {token_data['access_token']}"}
    profile = _http_json("https://api.github.com/user", headers=auth_headers)
    if not isinstance(profile, dict):
        raise OAuthError("Impossible de récupérer le profil GitHub.", 400)

    email = profile.get("email") or ""
    if not email:
        emails = _http_json("https://api.github.com/user/emails", headers=auth_headers)
        if isinstance(emails, list):
            primary = next(
                (item for item in emails if item.get("primary") and item.get("verified")),
                None,
            )
            verified = next((item for item in emails if item.get("verified")), None)
            chosen = primary or verified
            if chosen:
                email = chosen.get("email", "")

    return email, profile.get("login") or ""
