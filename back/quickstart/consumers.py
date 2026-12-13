import hashlib
from urllib.parse import parse_qs

from asgiref.sync import sync_to_async
from channels.generic.websocket import AsyncJsonWebsocketConsumer

from .models import Project

ROOM_PARTICIPANTS: dict[str, dict[str, str]] = {}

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


class CollabConsumer(AsyncJsonWebsocketConsumer):
    async def connect(self):
        self.collab_token = str(self.scope["url_route"]["kwargs"]["collab_token"])
        exists = await sync_to_async(
            Project.objects.filter(collab_token=self.collab_token).exists
        )()
        if not exists:
            await self.close(code=4404)
            return

        query = parse_qs(self.scope.get("query_string", b"").decode("utf-8"))
        raw_name = (query.get("name") or [""])[0].strip()
        self.display_name = raw_name[:40] if raw_name else "Invité"
        self.cursor_color = pick_cursor_color(self.channel_name)
        self.group_name = collab_group_name(self.collab_token)

        await self.channel_layer.group_add(self.group_name, self.channel_name)
        await self.accept()

        room = ROOM_PARTICIPANTS.setdefault(self.group_name, {})
        room[self.channel_name] = self.display_name
        await self._broadcast_presence()

    async def disconnect(self, close_code):
        group_name = getattr(self, "group_name", None)
        if not group_name:
            return
        room = ROOM_PARTICIPANTS.get(group_name)
        if room and self.channel_name in room:
            del room[self.channel_name]
            if not room:
                del ROOM_PARTICIPANTS[group_name]
        await self.channel_layer.group_discard(group_name, self.channel_name)
        if group_name in ROOM_PARTICIPANTS:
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
        if content.get("type") == "cursor_move":
            x = content.get("x")
            y = content.get("y")
            if isinstance(x, (int, float)) and isinstance(y, (int, float)):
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

    async def _broadcast_presence(self):
        participants = list(ROOM_PARTICIPANTS.get(self.group_name, {}).values())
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
