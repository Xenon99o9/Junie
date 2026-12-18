import json
import re
import secrets
from urllib import parse, request
from urllib.error import HTTPError, URLError

from django.conf import settings
from django.contrib.auth.models import User
from django.core.cache import cache
from django.db import IntegrityError, transaction

OAUTH_STATE_CACHE_PREFIX = "oauth_state:"
OAUTH_STATE_TTL_SECONDS = 600


class OAuthError(Exception):
    def __init__(self, message: str, status_code: int = 400):
        super().__init__(message)
        self.message = message
        self.status_code = status_code


def _normalize_path(path: str) -> str:
    return (path or "").rstrip("/")


def validate_redirect_uri(redirect_uri: str) -> str:
    uri = (redirect_uri or "").strip()
    if not uri:
        raise OAuthError("Paramètre 'redirect_uri' invalide.", 400)

    parsed = parse.urlparse(uri)
    if (
        parsed.scheme not in ("http", "https")
        or not parsed.netloc
        or parsed.username is not None
        or parsed.password is not None
        or parsed.fragment
    ):
        raise OAuthError("URL de redirection OAuth non autorisée.", 400)

    path_segments = [seg for seg in parsed.path.split("/") if seg]
    if ".." in path_segments:
        raise OAuthError("URL de redirection OAuth non autorisée.", 400)

    allowed_uris = getattr(settings, "OAUTH_ALLOWED_REDIRECT_URIS", [])
    uri_scheme = parsed.scheme.lower()
    uri_netloc = parsed.netloc.lower()
    uri_path = _normalize_path(parsed.path)

    for allowed in allowed_uris:
        allowed_parsed = parse.urlparse((allowed or "").strip())
        if allowed_parsed.scheme.lower() != uri_scheme:
            continue
        if allowed_parsed.netloc.lower() != uri_netloc:
            continue
        allowed_path = _normalize_path(allowed_parsed.path)
        if not allowed_path or allowed_path == uri_path:
            return uri

    raise OAuthError("URL de redirection OAuth non autorisée.", 400)


def generate_oauth_state() -> str:
    state = secrets.token_urlsafe(32)
    cache.set(f"{OAUTH_STATE_CACHE_PREFIX}{state}", True, timeout=OAUTH_STATE_TTL_SECONDS)
    return state


def validate_oauth_state(state: str) -> None:
    cleaned = (state or "").strip()
    if not cleaned:
        raise OAuthError("Paramètre 'state' OAuth requis.", 400)
    cache_key = f"{OAUTH_STATE_CACHE_PREFIX}{cleaned}"
    if not cache.get(cache_key):
        raise OAuthError("Paramètre 'state' OAuth invalide ou expiré.", 400)
    cache.delete(cache_key)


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


def _generate_unique_username(
    preferred: str,
    email: str,
    *,
    force_random_suffix: bool = False,
) -> str:
    base = preferred or email.split("@")[0]
    sanitized = re.sub(r"[^a-zA-Z0-9_.-]", "_", base).strip("_") or "user"
    sanitized = sanitized[:130]
    if force_random_suffix:
        candidate = f"{sanitized}_{secrets.token_hex(4)}"
    else:
        candidate = sanitized
    suffix = 1
    while User.objects.filter(username__iexact=candidate).exists():
        if suffix <= 20 and not force_random_suffix:
            candidate = f"{sanitized}_{suffix}"
        else:
            candidate = f"{sanitized}_{secrets.token_hex(4)}"
        suffix += 1
    return candidate


def get_or_create_oauth_user(email: str, preferred_username: str = "") -> tuple[User, bool]:
    normalized_email = (email or "").strip().lower()
    if not normalized_email:
        raise OAuthError("Aucune adresse email vérifiée retournée par le fournisseur OAuth.", 400)

    def _check_existing() -> User | None:
        existing = User.objects.filter(email__iexact=normalized_email).first()
        if existing is not None:
            if existing.is_staff or existing.is_superuser:
                raise OAuthError(
                    "La connexion OAuth automatique n'est pas autorisée pour les comptes administrateurs.",
                    403,
                )
        return existing

    existing = _check_existing()
    if existing is not None:
        return existing, False

    last_error: Exception | None = None
    for attempt in range(5):
        username = _generate_unique_username(
            preferred_username,
            normalized_email,
            force_random_suffix=(attempt > 0),
        )
        try:
            with transaction.atomic():
                existing = _check_existing()
                if existing is not None:
                    return existing, False
                user = User(username=username, email=normalized_email)
                user.set_unusable_password()
                user.save()
                return user, True
        except IntegrityError as exc:
            last_error = exc
            existing = _check_existing()
            if existing is not None:
                return existing, False

    raise OAuthError("Impossible de créer le compte utilisateur OAuth.", 409) from last_error


def exchange_google_code(
    code: str,
    redirect_uri: str,
    code_verifier: str = "",
) -> tuple[str, str]:
    client_id = getattr(settings, "GOOGLE_OAUTH_CLIENT_ID", "")
    client_secret = getattr(settings, "GOOGLE_OAUTH_CLIENT_SECRET", "")
    if not client_id or not client_secret:
        raise OAuthError("OAuth Google n'est pas configuré sur le serveur.", 503)

    payload = {
        "code": code,
        "client_id": client_id,
        "client_secret": client_secret,
        "redirect_uri": redirect_uri,
        "grant_type": "authorization_code",
    }
    if code_verifier:
        payload["code_verifier"] = code_verifier

    token_data = _http_json(
        "https://oauth2.googleapis.com/token",
        data=payload,
    )
    if not isinstance(token_data, dict) or not token_data.get("access_token"):
        raise OAuthError("Code Google invalide ou expiré.", 400)

    userinfo = _http_json(
        "https://www.googleapis.com/oauth2/v3/userinfo",
        headers={"Authorization": f"Bearer {token_data['access_token']}"},
    )
    if not isinstance(userinfo, dict) or not userinfo.get("email"):
        raise OAuthError("Impossible de récupérer l'email Google.", 400)
    if userinfo.get("email_verified") is not True:
        raise OAuthError("L'adresse email Google n'est pas vérifiée.", 400)

    return userinfo["email"], userinfo.get("name") or userinfo["email"].split("@")[0]


def exchange_github_code(
    code: str,
    redirect_uri: str,
    code_verifier: str = "",
) -> tuple[str, str]:
    client_id = getattr(settings, "GITHUB_OAUTH_CLIENT_ID", "")
    client_secret = getattr(settings, "GITHUB_OAUTH_CLIENT_SECRET", "")
    if not client_id or not client_secret:
        raise OAuthError("OAuth GitHub n'est pas configuré sur le serveur.", 503)

    payload = {
        "code": code,
        "client_id": client_id,
        "client_secret": client_secret,
        "redirect_uri": redirect_uri,
    }
    if code_verifier:
        payload["code_verifier"] = code_verifier

    token_data = _http_json(
        "https://github.com/login/oauth/access_token",
        data=payload,
    )
    if not isinstance(token_data, dict) or not token_data.get("access_token"):
        raise OAuthError("Code GitHub invalide ou expiré.", 400)

    auth_headers = {"Authorization": f"Bearer {token_data['access_token']}"}
    profile = _http_json("https://api.github.com/user", headers=auth_headers)
    if not isinstance(profile, dict):
        raise OAuthError("Impossible de récupérer le profil GitHub.", 400)

    emails = _http_json("https://api.github.com/user/emails", headers=auth_headers)
    email = ""
    if isinstance(emails, list):
        primary = next(
            (
                item
                for item in emails
                if isinstance(item, dict)
                and item.get("primary") is True
                and item.get("verified") is True
                and item.get("email")
            ),
            None,
        )
        verified = next(
            (
                item
                for item in emails
                if isinstance(item, dict)
                and item.get("verified") is True
                and item.get("email")
            ),
            None,
        )
        chosen = primary or verified
        if chosen:
            email = chosen.get("email", "")

    if not email:
        raise OAuthError("Aucune adresse email vérifiée retournée par GitHub.", 400)

    return email, profile.get("login") or ""
