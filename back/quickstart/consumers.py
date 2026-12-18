import hashlib
import math
import time
from urllib.parse import parse_qs

from asgiref.sync import sync_to_async
from channels.generic.websocket import AsyncJsonWebsocketConsumer
from django.conf import settings
from rest_framework_simplejwt.exceptions import TokenError
from rest_framework_simplejwt.tokens import AccessToken

from .models import Project, ProjectCollaborator

ROOM_PARTICIPANTS: dict[str, dict[str, str]] = {}

PRESENCE_KEY_PREFIX = "junie:presence:"
PRESENCE_TTL_SECONDS = 3600
CURSOR_THROTTLE_SECONDS = 0.033  # ~30 updates/sec max per client
VIEWPORT_THROTTLE_SECONDS = 0.05  # ~20 updates/sec max per client
MAX_SELECTION_CARD_IDS = 200
MUTATION_MSG_TYPES = {
    "card_create",
    "card_update",
    "card_delete",
    "cards_bulk_update",
    "wire_create",
    "wire_update",
    "wire_delete",
    "project_update",
}

CURSOR_COLORS = [
    "#6366f1",
    "#ec4899",
    "#10b981",
    "#f59e0b",
    "#0ea5e9",
    "#8b5cf6",
    "#ef4444",
    "#14b8a6",
]


def collab_group_name(collab_token: str) -> str:
    return f"collab_{str(collab_token).replace('-', '')}"


def pick_cursor_color(channel_name: str) -> str:
    digest = hashlib.sha256(channel_name.encode("utf-8")).digest()
    return CURSOR_COLORS[digest[0] % len(CURSOR_COLORS)]


def _is_finite_number(value) -> bool:
    return (
        not isinstance(value, bool)
        and isinstance(value, (int, float))
        and math.isfinite(value)
    )


def _get_redis_client():
    redis_url = (getattr(settings, "REDIS_URL", "") or "").strip()
    if not redis_url:
        return None
    import redis.asyncio as aioredis

    return aioredis.from_url(redis_url, decode_responses=True)


async def _presence_set(group_name: str, channel_name: str, display_name: str) -> None:
    client = _get_redis_client()
    if client is not None:
        key = f"{PRESENCE_KEY_PREFIX}{group_name}"
        try:
            await client.hset(key, channel_name, display_name)
            await client.expire(key, PRESENCE_TTL_SECONDS)
        finally:
            await client.aclose()
        return
    room = ROOM_PARTICIPANTS.setdefault(group_name, {})
    room[channel_name] = display_name


async def _presence_remove(group_name: str, channel_name: str) -> bool:
    client = _get_redis_client()
    if client is not None:
        key = f"{PRESENCE_KEY_PREFIX}{group_name}"
        try:
            await client.hdel(key, channel_name)
            remaining = await client.hlen(key)
            if remaining == 0:
                await client.delete(key)
            return remaining > 0
        finally:
            await client.aclose()
    room = ROOM_PARTICIPANTS.get(group_name)
    if room and channel_name in room:
        del room[channel_name]
        if not room:
            del ROOM_PARTICIPANTS[group_name]
    return group_name in ROOM_PARTICIPANTS


async def _presence_list(group_name: str) -> list[str]:
    client = _get_redis_client()
    if client is not None:
        key = f"{PRESENCE_KEY_PREFIX}{group_name}"
        try:
            values = await client.hvals(key)
            return list(values)
        finally:
            await client.aclose()
    return list(ROOM_PARTICIPANTS.get(group_name, {}).values())


def _is_strict_int(value) -> bool:
    return isinstance(value, int) and not isinstance(value, bool)


def _resolve_ws_role(
    project: Project,
    raw_token: str | None = None,
    requested_role: str | None = None,
) -> str:
    if raw_token:
        try:
            token = AccessToken(raw_token)
            user_id = token.get("user_id")
            if user_id is not None:
                user_id_int = int(user_id)
                if project.owner_id == user_id_int:
                    return "owner"
                membership = (
                    ProjectCollaborator.objects.filter(
                        project_id=project.id, user_id=user_id_int
                    )
                    .only("role")
                    .first()
                )
                if membership is not None:
                    return membership.role
        except (TokenError, TypeError, ValueError):
            pass
    if requested_role == ProjectCollaborator.Role.VIEWER:
        return ProjectCollaborator.Role.VIEWER
    return ProjectCollaborator.Role.EDITOR


class CollabConsumer(AsyncJsonWebsocketConsumer):
    cursor_throttle_seconds = CURSOR_THROTTLE_SECONDS
    viewport_throttle_seconds = VIEWPORT_THROTTLE_SECONDS

    async def connect(self):
        self.collab_token = str(self.scope["url_route"]["kwargs"]["collab_token"])
        project = await sync_to_async(
            Project.objects.filter(collab_token=self.collab_token)
            .only("id", "owner_id", "collab_enabled")
            .first
        )()
        if project is None:
            await self.close(code=4404)
            return
        if not project.collab_enabled:
            await self.close(code=4403)
            return

        raw_qs = self.scope.get("query_string", b"")
        if isinstance(raw_qs, bytes):
            decoded_qs = raw_qs.decode("utf-8", errors="replace")
        else:
            decoded_qs = str(raw_qs)
        query = parse_qs(decoded_qs)
        raw_name = (query.get("name") or [""])[0].strip()
        raw_token = (query.get("token") or [""])[0].strip()
        requested_role = (query.get("role") or [""])[0].strip().lower()

        self.display_name = raw_name[:40] if raw_name else "Invité"
        self.role = await sync_to_async(_resolve_ws_role)(
            project, raw_token, requested_role
        )
        self.cursor_color = pick_cursor_color(self.channel_name)
        self.group_name = collab_group_name(self.collab_token)
        self._last_cursor_ts = 0.0
        self._last_viewport_ts = 0.0

        await self.channel_layer.group_add(self.group_name, self.channel_name)
        await self.accept()

        await _presence_set(self.group_name, self.channel_name, self.display_name)
        await self._broadcast_presence()

    async def disconnect(self, close_code):
        group_name = getattr(self, "group_name", None)
        if not group_name:
            return
        has_remaining = await _presence_remove(group_name, self.channel_name)
        await self.channel_layer.group_discard(group_name, self.channel_name)
        if has_remaining:
            await self._broadcast_presence()
            await self.channel_layer.group_send(
                group_name,
                {
                    "type": "collab.event",
                    "event_type": "cursor_leave",
                    "sender_channel": self.channel_name,
                    "payload": {"id": self.channel_name},
                },
            )

    async def receive_json(self, content, **kwargs):
        if not isinstance(content, dict):
            return
        msg_type = content.get("type")
        if msg_type == "cursor_move":
            x = content.get("x")
            y = content.get("y")
            if not (_is_finite_number(x) and _is_finite_number(y)):
                return
            now = time.monotonic()
            if (
                self.cursor_throttle_seconds > 0
                and (now - getattr(self, "_last_cursor_ts", 0.0)) < self.cursor_throttle_seconds
            ):
                return
            self._last_cursor_ts = now
            await self.channel_layer.group_send(
                self.group_name,
                {
                    "type": "collab.event",
                    "event_type": "cursor_move",
                    "sender_channel": self.channel_name,
                    "payload": {
                        "id": self.channel_name,
                        "name": self.display_name,
                        "color": self.cursor_color,
                        "x": float(x),
                        "y": float(y),
                    },
                },
            )
        elif msg_type == "update_name":
            raw_name = content.get("name")
            if not isinstance(raw_name, str):
                return
            cleaned = raw_name.strip()[:40]
            self.display_name = cleaned if cleaned else "Invité"
            await _presence_set(self.group_name, self.channel_name, self.display_name)
            await self._broadcast_presence()
        elif msg_type == "selection_change":
            raw_card_ids = content.get("cardIds")
            if not isinstance(raw_card_ids, list) or len(raw_card_ids) > MAX_SELECTION_CARD_IDS:
                return
            if not all(_is_strict_int(cid) for cid in raw_card_ids):
                return
            editing_card_id = content.get("editingCardId")
            if editing_card_id is not None and not _is_strict_int(editing_card_id):
                return
            if getattr(self, "role", None) == ProjectCollaborator.Role.VIEWER:
                editing_card_id = None
            await self.channel_layer.group_send(
                self.group_name,
                {
                    "type": "collab.event",
                    "event_type": "selection_change",
                    "sender_channel": self.channel_name,
                    "payload": {
                        "sender_channel": self.channel_name,
                        "name": self.display_name,
                        "color": self.cursor_color,
                        "cardIds": list(raw_card_ids),
                        "editingCardId": editing_card_id,
                    },
                },
            )
        elif msg_type == "viewport_change":
            x = content.get("x")
            y = content.get("y")
            zoom = content.get("zoom")
            if not (_is_finite_number(x) and _is_finite_number(y) and _is_finite_number(zoom)):
                return
            if float(zoom) <= 0:
                return
            now = time.monotonic()
            if (
                self.viewport_throttle_seconds > 0
                and (now - getattr(self, "_last_viewport_ts", 0.0)) < self.viewport_throttle_seconds
            ):
                return
            self._last_viewport_ts = now
            await self.channel_layer.group_send(
                self.group_name,
                {
                    "type": "collab.event",
                    "event_type": "viewport_change",
                    "sender_channel": self.channel_name,
                    "payload": {
                        "sender_channel": self.channel_name,
                        "name": self.display_name,
                        "color": self.cursor_color,
                        "x": float(x),
                        "y": float(y),
                        "zoom": float(zoom),
                    },
                },
            )
        elif msg_type in MUTATION_MSG_TYPES:
            if getattr(self, "role", None) == ProjectCollaborator.Role.VIEWER:
                await self.send_json(
                    {
                        "type": "error",
                        "payload": {
                            "detail": "Les spectateurs ne peuvent pas modifier ce projet."
                        },
                    }
                )

    async def _broadcast_presence(self):
        participants = await _presence_list(self.group_name)
        await self.channel_layer.group_send(
            self.group_name,
            {
                "type": "collab.event",
                "event_type": "presence",
                "payload": {"participants": participants},
            },
        )

    async def collab_event(self, event):
        if event.get("sender_channel") == self.channel_name:
            return
        await self.send_json(
            {
                "type": event["event_type"],
                "payload": event["payload"],
            }
        )
        if event["event_type"] == "collab_revoked":
            await self.close(code=4403)
