from asgiref.sync import async_to_sync
from channels.layers import get_channel_layer
from django.conf import settings
from django.contrib.auth.models import Group, User
from django.db.models import Q
from django.shortcuts import get_object_or_404
from rest_framework import generics, parsers, permissions, status, viewsets
from rest_framework.exceptions import PermissionDenied
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework_simplejwt.exceptions import TokenError
from rest_framework_simplejwt.token_blacklist.models import (
    BlacklistedToken,
    OutstandingToken,
)
from rest_framework_simplejwt.tokens import RefreshToken
from rest_framework_simplejwt.views import TokenObtainPairView

from .consumers import collab_group_name
from .models import Card, Friendship, Project, Wire
from .oauth import (
    OAuthError,
    exchange_github_code,
    exchange_google_code,
    generate_oauth_state,
    get_or_create_oauth_user,
    validate_oauth_state,
    validate_redirect_uri,
)
from .serializers import (
    CardSerializer,
    ChangePasswordSerializer,
    EmailOrUsernameTokenObtainPairSerializer,
    FriendshipSerializer,
    GroupSerializer,
    ProfileSerializer,
    ProjectPublicSerializer,
    ProjectSerializer,
    RegisterSerializer,
    SoftUserSerializer,
    UserSerializer,
    WireSerializer,
)
from .throttles import ImageUploadRateThrottle


class UserViewSet(viewsets.ModelViewSet):
    """
    API endpoint that allows users to be viewed or edited (admin only).
    """

    queryset = User.objects.all().order_by("-date_joined")
    serializer_class = UserSerializer
    permission_classes = [permissions.IsAdminUser]


class GroupViewSet(viewsets.ModelViewSet):
    """
    API endpoint that allows groups to be viewed or edited (admin only).
    """

    queryset = Group.objects.all().order_by("name")
    serializer_class = GroupSerializer
    permission_classes = [permissions.IsAdminUser]
    


def _get_collab_project(request) -> Project | None:
    token = (request.headers.get("X-Collab-Token") or "").strip()
    if not token:
        return None
    try:
        return Project.objects.filter(collab_token=token).first()
    except Exception:
        return None


def broadcast_project_event(project: Project, event_type: str, payload: dict):
    channel_layer = get_channel_layer()
    if channel_layer is None:
        return
    async_to_sync(channel_layer.group_send)(
        collab_group_name(str(project.collab_token)),
        {
            "type": "collab.event",
            "event_type": event_type,
            "payload": payload,
        },
    )


def blacklist_user_tokens(user: User) -> None:
    for token in OutstandingToken.objects.filter(user=user):
        BlacklistedToken.objects.get_or_create(token=token)


class IsAuthenticatedOrCollabToken(permissions.BasePermission):
    def has_permission(self, request, view):
        if request.user and request.user.is_authenticated:
            return True
        return _get_collab_project(request) is not None


class ProjectViewSet(viewsets.ModelViewSet):
    queryset = Project.objects.all()
    serializer_class = ProjectSerializer
    permission_classes = [IsAuthenticatedOrCollabToken]
    pagination_class = None
    OWNER_ONLY_FIELDS = {"public", "collaborator_ids", "owner"}

    def get_permissions(self):
        if self.action == "create":
            return [permissions.IsAuthenticated()]
        return [IsAuthenticatedOrCollabToken()]

    def _is_project_owner(self, request, project: Project) -> bool:
        return bool(
            request.user
            and request.user.is_authenticated
            and project.owner_id == request.user.id
        )

    def get_queryset(self):
        collab_project = _get_collab_project(self.request)
        if collab_project is not None:
            return Project.objects.filter(pk=collab_project.pk)
        if not self.request.user.is_authenticated:
            return Project.objects.none()
        return (
            Project.objects.filter(
                Q(owner=self.request.user) | Q(collaborators=self.request.user)
            )
            .select_related("owner")
            .prefetch_related("collaborators", "cards", "wires")
            .distinct()
            .order_by("-updated_at", "-id")
        )

    def perform_create(self, serializer):
        serializer.save(owner=self.request.user)

    def update(self, request, *args, **kwargs):
        instance = self.get_object()
        if not self._is_project_owner(request, instance):
            if hasattr(request.data, "keys") and self.OWNER_ONLY_FIELDS.intersection(
                request.data.keys()
            ):
                raise PermissionDenied(
                    "Seul le propriétaire peut modifier ces champs."
                )
        return super().update(request, *args, **kwargs)

    def perform_update(self, serializer):
        project = serializer.save()
        broadcast_project_event(
            project,
            "project_updated",
            ProjectSerializer(project, context={"request": self.request}).data,
        )

    def destroy(self, request, *args, **kwargs):
        instance = self.get_object()
        if not self._is_project_owner(request, instance):
            raise PermissionDenied("Seul le propriétaire peut supprimer ce projet.")
        return super().destroy(request, *args, **kwargs)


class ProjectScopedMixin:
    permission_classes = [IsAuthenticatedOrCollabToken]
    pagination_class = None

    def get_queryset(self):
        collab_project = _get_collab_project(self.request)
        if collab_project is not None:
            return super().get_queryset().filter(project=collab_project)
        if not self.request.user.is_authenticated:
            return super().get_queryset().none()
        qs = super().get_queryset().filter(
            Q(project__owner=self.request.user) | Q(project__collaborators=self.request.user)
        ).distinct()
        project_id = self.request.query_params.get("project")
        if project_id is not None:
            qs = qs.filter(project_id=project_id)
        return qs


class CardViewSet(ProjectScopedMixin, viewsets.ModelViewSet):
    queryset = Card.objects.all()
    serializer_class = CardSerializer
    parser_classes = [parsers.MultiPartParser, parsers.FormParser, parsers.JSONParser]
    throttle_classes = [ImageUploadRateThrottle]

    def perform_create(self, serializer):
        card = serializer.save()
        broadcast_project_event(
            card.project,
            "card_created",
            CardSerializer(card, context={"request": self.request}).data,
        )

    def perform_update(self, serializer):
        card = serializer.save()
        broadcast_project_event(
            card.project,
            "card_updated",
            CardSerializer(card, context={"request": self.request}).data,
        )

    def perform_destroy(self, instance):
        project = instance.project
        card_id = instance.id
        instance.delete()
        broadcast_project_event(project, "card_deleted", {"id": card_id})


class WireViewSet(ProjectScopedMixin, viewsets.ModelViewSet):
    queryset = Wire.objects.all()
    serializer_class = WireSerializer

    def perform_create(self, serializer):
        wire = serializer.save()
        broadcast_project_event(
            wire.project,
            "wire_created",
            WireSerializer(wire, context={"request": self.request}).data,
        )

    def perform_update(self, serializer):
        wire = serializer.save()
        broadcast_project_event(
            wire.project,
            "wire_updated",
            WireSerializer(wire, context={"request": self.request}).data,
        )

    def perform_destroy(self, instance):
        project = instance.project
        wire_id = instance.id
        instance.delete()
        broadcast_project_event(project, "wire_deleted", {"id": wire_id})

class RegisterView(generics.CreateAPIView):
    queryset = User.objects.all()
    serializer_class = RegisterSerializer
    permission_classes = [permissions.AllowAny]
    authentication_classes = []
    throttle_scope = "register"


class LoginView(TokenObtainPairView):
    serializer_class = EmailOrUsernameTokenObtainPairSerializer
    permission_classes = [permissions.AllowAny]
    authentication_classes = []
    throttle_scope = "login"


class LogoutView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request):
        raw_refresh = (request.data.get("refresh") or "").strip()
        if not raw_refresh:
            return Response(
                {"detail": "Paramètre 'refresh' requis."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        try:
            token = RefreshToken(raw_refresh)
            token_user_id = token.get("user_id")
            if token_user_id is not None and str(token_user_id) != str(request.user.id):
                return Response(
                    {"detail": "Token de rafraîchissement invalide."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            token.blacklist()
        except TokenError:
            return Response(
                {"detail": "Token de rafraîchissement invalide ou déjà révoqué."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        return Response({"detail": "Déconnexion réussie."}, status=status.HTTP_200_OK)


class MeView(generics.RetrieveUpdateDestroyAPIView):
    serializer_class = ProfileSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_object(self):
        return self.request.user

    def perform_destroy(self, instance):
        blacklist_user_tokens(instance)
        instance.delete()


class ChangePasswordView(APIView):
    permission_classes = [permissions.IsAuthenticated]
    throttle_scope = "password_change"

    def post(self, request):
        serializer = ChangePasswordSerializer(data=request.data, context={"request": request})
        serializer.is_valid(raise_exception=True)
        request.user.set_password(serializer.validated_data["new_password"])
        request.user.save()
        blacklist_user_tokens(request.user)
        return Response({"detail": "Mot de passe mis à jour."}, status=status.HTTP_200_OK)


class UserSearchView(generics.ListAPIView):
    serializer_class = SoftUserSerializer
    permission_classes = [permissions.IsAuthenticated]
    pagination_class = None

    def get_queryset(self):
        query = (
            self.request.query_params.get("q")
            or self.request.query_params.get("search")
            or ""
        ).strip()
        if not query:
            return User.objects.none()
        return User.objects.filter(username__icontains=query).order_by("username")[:20]


class OAuthProvidersView(APIView):
    permission_classes = [permissions.AllowAny]
    authentication_classes = []

    def get(self, request):
        google_id = getattr(settings, "GOOGLE_OAUTH_CLIENT_ID", "")
        google_secret = getattr(settings, "GOOGLE_OAUTH_CLIENT_SECRET", "")
        github_id = getattr(settings, "GITHUB_OAUTH_CLIENT_ID", "")
        github_secret = getattr(settings, "GITHUB_OAUTH_CLIENT_SECRET", "")
        return Response(
            {
                "google": {
                    "enabled": bool(google_id and google_secret),
                    "client_id": google_id if (google_id and google_secret) else "",
                },
                "github": {
                    "enabled": bool(github_id and github_secret),
                    "client_id": github_id if (github_id and github_secret) else "",
                },
            }
        )


class OAuthStateView(APIView):
    permission_classes = [permissions.AllowAny]
    authentication_classes = []
    throttle_scope = "oauth"

    def get(self, request):
        return Response({"state": generate_oauth_state()}, status=status.HTTP_200_OK)


class OAuthLoginView(APIView):
    permission_classes = [permissions.AllowAny]
    authentication_classes = []
    throttle_scope = "oauth"
    provider = ""

    def post(self, request):
        code = (request.data.get("code") or "").strip()
        redirect_uri = (
            request.data.get("redirect_uri")
            or getattr(settings, "FRONTEND_URL", "http://localhost:5173")
        ).strip()
        state = request.data.get("state")
        code_verifier = (request.data.get("code_verifier") or "").strip()

        if not code:
            return Response(
                {"detail": "Paramètre 'code' requis."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        try:
            redirect_uri = validate_redirect_uri(redirect_uri)
            if state is not None or getattr(settings, "OAUTH_REQUIRE_STATE", False):
                validate_oauth_state(state or "")

            if self.provider == "google":
                if code_verifier:
                    email, preferred = exchange_google_code(
                        code, redirect_uri, code_verifier=code_verifier
                    )
                else:
                    email, preferred = exchange_google_code(code, redirect_uri)
            elif self.provider == "github":
                if code_verifier:
                    email, preferred = exchange_github_code(
                        code, redirect_uri, code_verifier=code_verifier
                    )
                else:
                    email, preferred = exchange_github_code(code, redirect_uri)
            else:
                return Response(
                    {"detail": "Fournisseur OAuth inconnu."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            user, created = get_or_create_oauth_user(email, preferred)
        except OAuthError as exc:
            return Response({"detail": exc.message}, status=exc.status_code)

        refresh = RefreshToken.for_user(user)
        return Response(
            {
                "access": str(refresh.access_token),
                "refresh": str(refresh),
                "created": created,
                "user": ProfileSerializer(user).data,
            },
            status=status.HTTP_200_OK,
        )


class GoogleOAuthLoginView(OAuthLoginView):
    provider = "google"


class GitHubOAuthLoginView(OAuthLoginView):
    provider = "github"


def clone_project_for_user(
    source_project: Project,
    target_user: User,
    override_data: dict | None = None,
) -> tuple[Project, list[Card], list[Wire]]:
    override = override_data or {}
    project_override = override.get("project") if isinstance(override.get("project"), dict) else {}

    title = (
        override.get("title")
        or project_override.get("title")
        or f"{source_project.title} (copie)"
    )
    cloned_project = Project.objects.create(
        owner=target_user,
        title=title,
        description=project_override.get("description", source_project.description),
        public=False,
        theme=project_override.get("theme", source_project.theme),
        background_color=project_override.get(
            "background_color", source_project.background_color
        ),
        background_pattern=project_override.get(
            "background_pattern", source_project.background_pattern
        ),
        wire_color=project_override.get("wire_color", source_project.wire_color),
        wire_style=project_override.get("wire_style", source_project.wire_style),
    )

    cards_payload = override.get("cards")
    wires_payload = override.get("wires")

    id_map: dict[int, int] = {}
    cloned_cards: list[Card] = []

    if isinstance(cards_payload, list):
        for item in cards_payload:
            if not isinstance(item, dict):
                continue
            new_card = Card.objects.create(
                project=cloned_project,
                card_type=item.get("card_type") or Card.CardType.TEXT,
                text=item.get("text") or "",
                image_url=item.get("image_url") or None,
                sticker_name=item.get("sticker_name") or "",
                background_color=item.get("background_color") or "",
                text_color=item.get("text_color") or "",
                font_family=item.get("font_family") or "sans",
                font_size=int(item.get("font_size") or 16),
                font_bold=bool(item.get("font_bold", False)),
                font_italic=bool(item.get("font_italic", False)),
                opacity=float(item.get("opacity", 1.0)),
                x=float(item.get("x", 0)),
                y=float(item.get("y", 0)),
                width=float(item.get("width", 120)),
                height=float(item.get("height", 100)),
                index=int(item.get("index", 10)),
            )
            if item.get("id") is not None:
                id_map[int(item["id"])] = new_card.id
            cloned_cards.append(new_card)
    else:
        for card in source_project.cards.all():
            new_card = Card.objects.create(
                project=cloned_project,
                card_type=card.card_type,
                text=card.text,
                image=card.image,
                image_url=card.image_url,
                sticker_name=card.sticker_name,
                background_color=card.background_color,
                text_color=card.text_color,
                font_family=card.font_family,
                font_size=card.font_size,
                font_bold=card.font_bold,
                font_italic=card.font_italic,
                opacity=card.opacity,
                x=card.x,
                y=card.y,
                width=card.width,
                height=card.height,
                index=card.index,
            )
            id_map[card.id] = new_card.id
            cloned_cards.append(new_card)

    cloned_wires: list[Wire] = []
    if isinstance(wires_payload, list):
        for item in wires_payload:
            if not isinstance(item, dict):
                continue
            from_id = id_map.get(int(item["fromId"])) if item.get("fromId") is not None else None
            to_id = id_map.get(int(item["toId"])) if item.get("toId") is not None else None
            if from_id and to_id:
                cloned_wires.append(
                    Wire.objects.create(
                        project=cloned_project,
                        fromId=from_id,
                        fromSide=item.get("fromSide") or Wire.Side.NORTH,
                        toId=to_id,
                        toSide=item.get("toSide") or Wire.Side.NORTH,
                        color=item.get("color") or "",
                        style=item.get("style") or "",
                        stroke_width=int(item.get("stroke_width") or 3),
                        label=item.get("label") or "",
                        arrow_mode=item.get("arrow_mode") or "end",
                    )
                )
    else:
        for wire in source_project.wires.all():
            from_id = id_map.get(wire.fromId) if wire.fromId is not None else None
            to_id = id_map.get(wire.toId) if wire.toId is not None else None
            if from_id and to_id:
                cloned_wires.append(
                    Wire.objects.create(
                        project=cloned_project,
                        fromId=from_id,
                        fromSide=wire.fromSide,
                        toId=to_id,
                        toSide=wire.toSide,
                        color=wire.color,
                        style=wire.style,
                        stroke_width=wire.stroke_width,
                        label=wire.label,
                        arrow_mode=wire.arrow_mode,
                    )
                )

    return cloned_project, cloned_cards, cloned_wires


class SharedProjectDetailView(APIView):
    permission_classes = [permissions.AllowAny]
    authentication_classes = []

    def get(self, request, share_token):
        project = get_object_or_404(Project, share_token=share_token)
        return Response(
            {
                "project": ProjectPublicSerializer(project, context={"request": request}).data,
                "cards": CardSerializer(
                    project.cards.all(), many=True, context={"request": request}
                ).data,
                "wires": WireSerializer(
                    project.wires.all(), many=True, context={"request": request}
                ).data,
            }
        )


class CollabProjectDetailView(APIView):
    permission_classes = [permissions.AllowAny]
    authentication_classes = []

    def get(self, request, collab_token):
        project = get_object_or_404(Project, collab_token=collab_token)
        return Response(
            {
                "project": ProjectSerializer(project, context={"request": request}).data,
                "cards": CardSerializer(
                    project.cards.all(), many=True, context={"request": request}
                ).data,
                "wires": WireSerializer(
                    project.wires.all(), many=True, context={"request": request}
                ).data,
            }
        )


class SharedProjectCloneView(APIView):
    permission_classes = [permissions.IsAuthenticated]
    throttle_scope = "clone"

    def post(self, request, share_token):
        source = get_object_or_404(Project, share_token=share_token)
        cloned_project, cloned_cards, cloned_wires = clone_project_for_user(
            source, request.user, request.data if isinstance(request.data, dict) else None
        )
        return Response(
            {
                "project": ProjectSerializer(cloned_project, context={"request": request}).data,
                "cards": CardSerializer(
                    cloned_cards, many=True, context={"request": request}
                ).data,
                "wires": WireSerializer(
                    cloned_wires, many=True, context={"request": request}
                ).data,
            },
            status=status.HTTP_201_CREATED,
        )


class UserPublicProjectsView(generics.ListAPIView):
    serializer_class = ProjectPublicSerializer
    permission_classes = [permissions.IsAuthenticated]
    pagination_class = None

    def get_queryset(self):
        target_user = get_object_or_404(User, pk=self.kwargs["user_id"])
        return (
            Project.objects.filter(owner=target_user, public=True)
            .select_related("owner")
            .prefetch_related("cards", "wires")
            .order_by("-updated_at", "-id")
        )


class CopyPublicProjectView(APIView):
    permission_classes = [permissions.IsAuthenticated]
    throttle_scope = "clone"

    def post(self, request, project_id):
        source = get_object_or_404(
            Project,
            Q(pk=project_id) & (Q(public=True) | Q(owner=request.user)),
        )
        cloned_project, cloned_cards, cloned_wires = clone_project_for_user(
            source, request.user
        )
        return Response(
            {
                "project": ProjectSerializer(cloned_project, context={"request": request}).data,
                "cards": CardSerializer(
                    cloned_cards, many=True, context={"request": request}
                ).data,
                "wires": WireSerializer(
                    cloned_wires, many=True, context={"request": request}
                ).data,
            },
            status=status.HTTP_201_CREATED,
        )


class FriendListView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        user = request.user
        accepted = Friendship.objects.filter(
            Q(from_user=user) | Q(to_user=user),
            status=Friendship.Status.ACCEPTED,
        ).select_related("from_user", "to_user")
        incoming = Friendship.objects.filter(
            to_user=user, status=Friendship.Status.PENDING
        ).select_related("from_user", "to_user")
        outgoing = Friendship.objects.filter(
            from_user=user, status=Friendship.Status.PENDING
        ).select_related("from_user", "to_user")

        return Response(
            {
                "friends": FriendshipSerializer(accepted, many=True).data,
                "incoming": FriendshipSerializer(incoming, many=True).data,
                "outgoing": FriendshipSerializer(outgoing, many=True).data,
            }
        )


class FriendRequestCreateView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request):
        to_user_id = request.data.get("to_user")
        if not to_user_id:
            return Response(
                {"detail": "Champ 'to_user' requis."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        target = get_object_or_404(User, pk=to_user_id)
        if target.pk == request.user.pk:
            return Response(
                {"detail": "Vous ne pouvez pas vous ajouter vous-même en ami."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        existing = Friendship.objects.filter(
            Q(from_user=request.user, to_user=target)
            | Q(from_user=target, to_user=request.user)
        ).first()
        if existing:
            if (
                existing.status == Friendship.Status.PENDING
                and existing.from_user_id == target.pk
            ):
                existing.status = Friendship.Status.ACCEPTED
                existing.save(update_fields=["status"])
                return Response(FriendshipSerializer(existing).data, status=status.HTTP_200_OK)
            return Response(
                {"detail": "Une demande d'ami ou une amitié existe déjà."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        friendship = Friendship.objects.create(from_user=request.user, to_user=target)
        return Response(
            FriendshipSerializer(friendship).data, status=status.HTTP_201_CREATED
        )


class FriendRequestAcceptView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, pk):
        friendship = get_object_or_404(
            Friendship,
            pk=pk,
            to_user=request.user,
            status=Friendship.Status.PENDING,
        )
        friendship.status = Friendship.Status.ACCEPTED
        friendship.save(update_fields=["status"])
        return Response(FriendshipSerializer(friendship).data, status=status.HTTP_200_OK)


class FriendshipDeleteView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def delete(self, request, pk):
        friendship = get_object_or_404(
            Friendship,
            Q(pk=pk) & (Q(from_user=request.user) | Q(to_user=request.user)),
        )
        friendship.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)