from django.urls import path

from . import consumers

websocket_urlpatterns = [
    path("ws/collab/<uuid:collab_token>/", consumers.CollabConsumer.as_asgi()),
]
