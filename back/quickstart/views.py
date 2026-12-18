import math
import os
import uuid

from asgiref.sync import async_to_sync
from channels.layers import get_channel_layer
from django.conf import settings
from django.contrib.auth.models import Group, User
from django.core.files.base import ContentFile
from django.core.files.storage import default_storage
from django.db import IntegrityError, connection, transaction
from django.db.models import Count, Prefetch, Q
from django.db.models.functions import Lower
from django.http import Http404
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import generics, parsers, permissions, status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.pagination import PageNumberPagination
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
from .models import (
    Card,
    CardComment,
    CardReaction,
    Friendship,
    Project,
    ProjectCollaborator,
    ProjectSnapshot,
    Wire,
)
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
    CardCommentSerializer,
    CardSerializer,
    ChangePasswordSerializer,
    EmailOrUsernameTokenObtainPairSerializer,
    FriendshipSerializer,
    GroupSerializer,
    ProfileSerializer,
    ProjectPublicSerializer,
    ProjectSerializer,
    ProjectSnapshotSerializer,
    RegisterSerializer,
    SoftUserSerializer,
    UserSerializer,
    WireSerializer,
    build_card_reactions_summary,
    validate_css_color,
)
from .throttles import ImageUploadRateThrottle


def touch_project(project_id: int) -> None:
    Project.objects.filter(pk=project_id).update(updated_at=timezone.now())


def _delete_image_if_unused(image_name: str) -> None:
    if not image_name:
        return
    if not Card.objects.filter(image=image_name).exists():
        try:
            if default_storage.exists(image_name):
                default_storage.delete(image_name)
        except Exception:
            pass


def _parse_int_id(raw_value, field_name: str) -> int:
    if raw_value is None or isinstance(raw_value, bool):
        raise ValidationError({field_name: ["Identifiant numérique invalide."]})
    try:
        return int(raw_value)
    except (TypeError, ValueError) as exc:
        raise ValidationError({field_name: ["Identifiant numérique invalide."]}) from exc


class HealthCheckView(APIView):
    permission_classes = [permissions.AllowAny]
    authentication_classes = []

    def get(self, request):
        try:
            with connection.cursor() as cursor:
                cursor.execute("SELECT 1")
                cursor.fetchone()
        except Exception:
            return Response(
                {"status": "error"},
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )
        return Response({"status": "ok"}, status=status.HTTP_200_OK)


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
        return Project.objects.filter(collab_token=token, collab_enabled=True).first()
    except Exception:
        return None


def _get_project_role(request, project: Project) -> str | None:
    user = getattr(request, "user", None)
    if user and user.is_authenticated and project.owner_id == user.id:
        return "owner"
    collab_token = (request.headers.get("X-Collab-Token") or "").strip()
    if collab_token and project.collab_enabled and str(project.collab_token) == collab_token:
        return ProjectCollaborator.Role.EDITOR
    if user and user.is_authenticated:
        membership = (
            ProjectCollaborator.objects.filter(project=project, user=user)
            .only("role")
            .first()
        )
        if membership is not None:
            return membership.role
    return None


def _can_edit_project(request, project: Project) -> bool:
    return _get_project_role(request, project) in ("owner", ProjectCollaborator.Role.EDITOR)


class OptionalPageNumberPagination(PageNumberPagination):
    """Paginates only when ?page= is present, preserving legacy array responses otherwise."""

    page_size = 20
    page_size_query_param = "page_size"
    max_page_size = 50

    def paginate_queryset(self, queryset, request, view=None):
        if "page" not in request.query_params:
            return None
        return super().paginate_queryset(queryset, request, view=view)


def _collaborator_memberships_prefetch() -> Prefetch:
    return Prefetch(
        "collaborator_memberships",
        queryset=ProjectCollaborator.objects.select_related("user"),
    )


def _apply_project_search_and_ordering(qs, request):
    q = (request.query_params.get("q") or "").strip()
    if q:
        qs = qs.filter(Q(title__icontains=q) | Q(description__icontains=q))

    ordering = (request.query_params.get("ordering") or "-updated_at").strip()
    if ordering == "title":
        qs = qs.order_by(Lower("title"), "id")
    elif ordering == "-title":
        qs = qs.order_by(Lower("title").desc(), "-id")
    elif ordering == "cards_count":
        qs = qs.annotate(_cards_count=Count("cards", distinct=True)).order_by(
            "_cards_count", "-updated_at", "-id"
        )
    elif ordering == "-cards_count":
        qs = qs.annotate(_cards_count=Count("cards", distinct=True)).order_by(
            "-_cards_count", "-updated_at", "-id"
        )
    elif ordering == "updated_at":
        qs = qs.order_by("updated_at", "id")
    else:
        qs = qs.order_by("-updated_at", "-id")
    return qs


def broadcast_project_event_by_token(collab_token: str, event_type: str, payload: dict):
    channel_layer = get_channel_layer()
    if channel_layer is None:
        return
    async_to_sync(channel_layer.group_send)(
        collab_group_name(str(collab_token)),
        {
            "type": "collab.event",
            "event_type": event_type,
            "payload": payload,
        },
    )


def broadcast_project_event(project: Project, event_type: str, payload: dict):
    broadcast_project_event_by_token(str(project.collab_token), event_type, payload)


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
    pagination_class = OptionalPageNumberPagination
    OWNER_ONLY_FIELDS = {
        "public",
        "collaborator_ids",
        "collaborator_roles",
        "owner",
        "share_enabled",
        "collab_enabled",
    }

    def get_permissions(self):
        if self.action in ("create", "rotate_share_token", "rotate_collab_token"):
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
            return (
                Project.objects.filter(pk=collab_project.pk)
                .select_related("owner")
                .prefetch_related(_collaborator_memberships_prefetch(), "cards", "wires")
            )
        if not self.request.user.is_authenticated:
            return Project.objects.none()

        user = self.request.user
        scope = (self.request.query_params.get("scope") or "all").strip().lower()
        if scope == "mine":
            base_qs = Project.objects.filter(owner=user)
        elif scope == "shared":
            base_qs = Project.objects.filter(collaborators=user).exclude(owner=user)
        elif scope == "public":
            base_qs = Project.objects.filter(
                Q(owner=user) | Q(collaborators=user), public=True
            )
        elif scope == "private":
            base_qs = Project.objects.filter(
                Q(owner=user) | Q(collaborators=user), public=False
            )
        else:
            base_qs = Project.objects.filter(Q(owner=user) | Q(collaborators=user))

        qs = (
            base_qs.select_related("owner")
            .prefetch_related(_collaborator_memberships_prefetch(), "cards", "wires")
            .distinct()
        )
        return _apply_project_search_and_ordering(qs, self.request)

    def perform_create(self, serializer):
        serializer.save(owner=self.request.user)

    def update(self, request, *args, **kwargs):
        instance = self.get_object()
        if not _can_edit_project(request, instance):
            raise PermissionDenied("Les spectateurs ne peuvent pas modifier ce projet.")
        if not self._is_project_owner(request, instance):
            if hasattr(request.data, "keys") and self.OWNER_ONLY_FIELDS.intersection(
                request.data.keys()
            ):
                raise PermissionDenied(
                    "Seul le propriétaire peut modifier ces champs."
                )
        return super().update(request, *args, **kwargs)

    def perform_update(self, serializer):
        was_collab_enabled = serializer.instance.collab_enabled
        project = serializer.save()
        if was_collab_enabled and not project.collab_enabled:
            broadcast_project_event_by_token(
                str(project.collab_token),
                "collab_revoked",
                {"project_id": project.id, "reason": "collab_disabled"},
            )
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

    def perform_destroy(self, instance):
        project_id = instance.id
        collab_token = str(instance.collab_token)
        image_names = list(
            instance.cards.exclude(image="")
            .exclude(image__isnull=True)
            .values_list("image", flat=True)
        )
        instance.delete()
        for image_name in image_names:
            _delete_image_if_unused(image_name)
        broadcast_project_event_by_token(collab_token, "project_deleted", {"id": project_id})

    @action(detail=True, methods=["post"], url_path="rotate-share-token")
    def rotate_share_token(self, request, pk=None):
        project = self.get_object()
        if not self._is_project_owner(request, project):
            raise PermissionDenied(
                "Seul le propriétaire peut régénérer le lien de partage."
            )
        project.share_token = uuid.uuid4()
        project.save(update_fields=["share_token", "updated_at"])
        return Response(
            ProjectSerializer(project, context={"request": request}).data,
            status=status.HTTP_200_OK,
        )

    @action(detail=True, methods=["post"], url_path="rotate-collab-token")
    def rotate_collab_token(self, request, pk=None):
        project = self.get_object()
        if not self._is_project_owner(request, project):
            raise PermissionDenied(
                "Seul le propriétaire peut régénérer le lien de collaboration."
            )
        old_token = str(project.collab_token)
        project.collab_token = uuid.uuid4()
        project.save(update_fields=["collab_token", "updated_at"])
        broadcast_project_event_by_token(
            old_token,
            "collab_revoked",
            {"project_id": project.id, "reason": "token_rotated"},
        )
        return Response(
            ProjectSerializer(project, context={"request": request}).data,
            status=status.HTTP_200_OK,
        )


class PublicProjectsListView(generics.ListAPIView):
    serializer_class = ProjectPublicSerializer
    permission_classes = [permissions.AllowAny]
    pagination_class = OptionalPageNumberPagination

    def get_queryset(self):
        qs = (
            Project.objects.filter(public=True)
            .select_related("owner")
            .prefetch_related("cards", "wires")
        )
        return _apply_project_search_and_ordering(qs, self.request)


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
            project_id_int = _parse_int_id(project_id, "project")
            qs = qs.filter(project_id=project_id_int)
        return qs

    def update(self, request, *args, **kwargs):
        instance = self.get_object()
        if not _can_edit_project(request, instance.project):
            raise PermissionDenied("Les spectateurs ne peuvent pas modifier ce projet.")
        return super().update(request, *args, **kwargs)

    def destroy(self, request, *args, **kwargs):
        instance = self.get_object()
        if not _can_edit_project(request, instance.project):
            raise PermissionDenied("Les spectateurs ne peuvent pas modifier ce projet.")
        return super().destroy(request, *args, **kwargs)


class CardViewSet(ProjectScopedMixin, viewsets.ModelViewSet):
    queryset = Card.objects.all()
    serializer_class = CardSerializer
    parser_classes = [parsers.MultiPartParser, parsers.FormParser, parsers.JSONParser]
    throttle_classes = [ImageUploadRateThrottle]

    def get_queryset(self):
        return super().get_queryset().prefetch_related("comments", "reactions")

    def perform_create(self, serializer):
        card = serializer.save()
        touch_project(card.project_id)
        broadcast_project_event(
            card.project,
            "card_created",
            CardSerializer(card, context={"request": self.request}).data,
        )

    def perform_update(self, serializer):
        old_project = serializer.instance.project
        old_image_name = serializer.instance.image.name if serializer.instance.image else ""
        card = serializer.save()
        new_image_name = card.image.name if card.image else ""
        if old_image_name and old_image_name != new_image_name:
            _delete_image_if_unused(old_image_name)
        touch_project(card.project_id)
        if old_project.id != card.project_id:
            touch_project(old_project.id)
            broadcast_project_event(old_project, "card_deleted", {"id": card.id})
        broadcast_project_event(
            card.project,
            "card_updated",
            CardSerializer(card, context={"request": self.request}).data,
        )

    def perform_destroy(self, instance):
        project = instance.project
        card_id = instance.id
        old_image_name = instance.image.name if instance.image else ""
        with transaction.atomic():
            attached_wires = Wire.objects.filter(Q(fromId=card_id) | Q(toId=card_id))
            deleted_wire_ids = list(attached_wires.values_list("id", flat=True))
            attached_wires.delete()
            instance.delete()
            touch_project(project.id)
        _delete_image_if_unused(old_image_name)
        for wire_id in deleted_wire_ids:
            broadcast_project_event(project, "wire_deleted", {"id": wire_id})
        broadcast_project_event(project, "card_deleted", {"id": card_id})

    @action(detail=False, methods=["patch"], url_path="bulk")
    def bulk_update(self, request):
        if not isinstance(request.data, dict):
            return Response(
                {"detail": "Le corps de la requête doit être un objet JSON."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if "updates" in request.data:
            raw_updates = request.data.get("updates")
        elif "cards" in request.data:
            raw_updates = request.data.get("cards")
        else:
            return Response(
                {"detail": "Champ 'updates' requis (liste d'objets)."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        if not isinstance(raw_updates, list):
            return Response(
                {"updates": ["Une liste de mises à jour est attendue."]},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if len(raw_updates) > 500:
            return Response(
                {"updates": ["Maximum 500 cartes par mise à jour groupée."]},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if not raw_updates:
            return Response({"cards": []}, status=status.HTTP_200_OK)

        parsed_items: list[tuple[int, dict]] = []
        card_ids: list[int] = []
        for idx, item in enumerate(raw_updates):
            if not isinstance(item, dict):
                raise ValidationError(
                    {"updates": [f"Élément invalide à l'index {idx} (objet attendu)."]}
                )
            card_id = _parse_int_id(item.get("id"), "id")
            fields = {k: v for k, v in item.items() if k != "id"}
            parsed_items.append((card_id, fields))
            card_ids.append(card_id)

        cards_by_id = {
            c.id: c
            for c in Card.objects.select_related("project")
            .prefetch_related("comments", "reactions")
            .filter(pk__in=set(card_ids))
        }
        missing_ids = [cid for cid in card_ids if cid not in cards_by_id]
        if missing_ids:
            return Response(
                {"detail": f"Carte(s) introuvable(s): {missing_ids}."},
                status=status.HTTP_404_NOT_FOUND,
            )

        # Verify edit permissions on every affected project before mutating anything
        checked_project_ids: set[int] = set()
        for cid, _ in parsed_items:
            project = cards_by_id[cid].project
            if project.id not in checked_project_ids:
                if not _can_edit_project(request, project):
                    raise PermissionDenied(
                        "Vous n'avez pas la permission de modifier une ou plusieurs cartes."
                    )
                checked_project_ids.add(project.id)

        affected_projects: dict[int, Project] = {}
        updated_by_project: dict[int, list[dict]] = {}
        deleted_from_project: list[tuple[Project, int]] = []
        unused_images: list[str] = []
        all_serialized: list[dict] = []

        with transaction.atomic():
            for cid, fields in parsed_items:
                card = cards_by_id[cid]
                old_project = card.project
                old_image_name = card.image.name if card.image else ""
                serializer = CardSerializer(
                    card,
                    data=fields,
                    partial=True,
                    context={"request": request},
                )
                serializer.is_valid(raise_exception=True)
                updated_card = serializer.save()
                cards_by_id[cid] = updated_card

                new_image_name = updated_card.image.name if updated_card.image else ""
                if old_image_name and old_image_name != new_image_name:
                    unused_images.append(old_image_name)

                serialized_card = CardSerializer(
                    updated_card, context={"request": request}
                ).data
                all_serialized.append(serialized_card)

                affected_projects[updated_card.project_id] = updated_card.project
                updated_by_project.setdefault(updated_card.project_id, []).append(
                    serialized_card
                )
                if old_project.id != updated_card.project_id:
                    affected_projects[old_project.id] = old_project
                    deleted_from_project.append((old_project, updated_card.id))

            if affected_projects:
                Project.objects.filter(pk__in=affected_projects.keys()).update(
                    updated_at=timezone.now()
                )

        for image_name in unused_images:
            _delete_image_if_unused(image_name)

        for old_project, card_id in deleted_from_project:
            broadcast_project_event(old_project, "card_deleted", {"id": card_id})

        for project_id, cards_data in updated_by_project.items():
            broadcast_project_event(
                affected_projects[project_id],
                "cards_bulk_updated",
                {"cards": cards_data},
            )

        return Response({"cards": all_serialized}, status=status.HTTP_200_OK)


class WireViewSet(ProjectScopedMixin, viewsets.ModelViewSet):
    queryset = Wire.objects.all()
    serializer_class = WireSerializer

    def perform_create(self, serializer):
        wire = serializer.save()
        touch_project(wire.project_id)
        broadcast_project_event(
            wire.project,
            "wire_created",
            WireSerializer(wire, context={"request": self.request}).data,
        )

    def perform_update(self, serializer):
        old_project_id = serializer.instance.project_id
        wire = serializer.save()
        touch_project(wire.project_id)
        if old_project_id != wire.project_id:
            touch_project(old_project_id)
        broadcast_project_event(
            wire.project,
            "wire_updated",
            WireSerializer(wire, context={"request": self.request}).data,
        )

    def perform_destroy(self, instance):
        project = instance.project
        wire_id = instance.id
        instance.delete()
        touch_project(project.id)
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


def _clone_parse_int(value, default: int, field_name: str, *, min_val: int | None = None, max_val: int | None = None) -> int:
    if value is None:
        return default
    if isinstance(value, bool):
        raise ValidationError({field_name: ["Valeur entière invalide."]})
    try:
        parsed = int(value)
    except (TypeError, ValueError) as exc:
        raise ValidationError({field_name: ["Valeur entière invalide."]}) from exc
    if min_val is not None and parsed < min_val:
        raise ValidationError({field_name: [f"La valeur doit être >= {min_val}."]})
    if max_val is not None and parsed > max_val:
        raise ValidationError({field_name: [f"La valeur doit être <= {max_val}."]})
    return parsed


def _clone_parse_float(value, default: float, field_name: str, *, min_val: float | None = None, max_val: float | None = None) -> float:
    if value is None:
        return default
    if isinstance(value, bool):
        raise ValidationError({field_name: ["Valeur numérique invalide."]})
    try:
        parsed = float(value)
    except (TypeError, ValueError) as exc:
        raise ValidationError({field_name: ["Valeur numérique invalide."]}) from exc
    if not math.isfinite(parsed):
        raise ValidationError({field_name: ["Valeur numérique finie requise."]})
    if min_val is not None and parsed < min_val:
        raise ValidationError({field_name: [f"La valeur doit être >= {min_val}."]})
    if max_val is not None and parsed > max_val:
        raise ValidationError({field_name: [f"La valeur doit être <= {max_val}."]})
    return parsed


def _clone_parse_str(value, default: str, field_name: str, *, max_length: int | None = None) -> str:
    if value is None:
        return default
    if not isinstance(value, str):
        raise ValidationError({field_name: ["Chaîne de caractères attendue."]})
    if max_length is not None and len(value) > max_length:
        raise ValidationError({field_name: [f"Maximum {max_length} caractères."]})
    return value


def _clone_parse_color(value, default: str, field_name: str) -> str:
    if value is None:
        return default
    if not isinstance(value, str):
        raise ValidationError({field_name: ["Chaîne de couleur attendue."]})
    try:
        return validate_css_color(value)
    except ValidationError as exc:
        raise ValidationError({field_name: exc.detail}) from exc


def _duplicate_card_image(source_card: Card, target_card: Card, created_files: list[str]) -> None:
    if not source_card.image or not source_card.image.name:
        return
    try:
        if not default_storage.exists(source_card.image.name):
            return
        with default_storage.open(source_card.image.name, "rb") as src_file:
            data = src_file.read()
        base_name = os.path.basename(source_card.image.name) or "card_image"
        target_card.image.save(base_name, ContentFile(data), save=False)
        if target_card.image and target_card.image.name:
            created_files.append(target_card.image.name)
    except Exception:
        target_card.image = None


def clone_project_for_user(
    source_project: Project,
    target_user: User,
    override_data: dict | None = None,
) -> tuple[Project, list[Card], list[Wire]]:
    if override_data is not None and not isinstance(override_data, dict):
        raise ValidationError({"detail": "Le corps de la requête doit être un objet JSON."})
    override = override_data or {}

    raw_project_override = override.get("project")
    if raw_project_override is not None and not isinstance(raw_project_override, dict):
        raise ValidationError({"project": ["Le champ 'project' doit être un objet JSON."]})
    project_override = raw_project_override or {}

    raw_title = override.get("title")
    if raw_title is None:
        raw_title = project_override.get("title")
    if raw_title is not None and not isinstance(raw_title, str):
        raise ValidationError({"title": ["Le titre doit être une chaîne de caractères."]})
    title = (raw_title or "").strip() or f"{source_project.title} (copie)"

    description = project_override.get("description", source_project.description)
    if description is not None and not isinstance(description, str):
        raise ValidationError({"description": ["La description doit être une chaîne de caractères."]})

    theme = _clone_parse_str(
        project_override.get("theme"), source_project.theme, "theme", max_length=40
    )
    background_color = _clone_parse_color(
        project_override.get("background_color"),
        source_project.background_color,
        "background_color",
    )
    background_pattern = _clone_parse_str(
        project_override.get("background_pattern"),
        source_project.background_pattern,
        "background_pattern",
        max_length=16,
    )
    wire_color = _clone_parse_color(
        project_override.get("wire_color"), source_project.wire_color, "wire_color"
    )
    wire_style = _clone_parse_str(
        project_override.get("wire_style"), source_project.wire_style, "wire_style", max_length=16
    )

    cards_payload = override.get("cards")
    wires_payload = override.get("wires")
    if cards_payload is not None and not isinstance(cards_payload, list):
        raise ValidationError({"cards": ["Le champ 'cards' doit être une liste."]})
    if wires_payload is not None and not isinstance(wires_payload, list):
        raise ValidationError({"wires": ["Le champ 'wires' doit être une liste."]})

    valid_card_types = {choice[0] for choice in Card.CardType.choices}
    valid_card_shapes = {choice[0] for choice in Card.CardShape.choices}
    valid_wire_sides = {choice[0] for choice in Wire.Side.choices}
    valid_arrow_modes = {"none", "end", "both"}

    created_image_files: list[str] = []
    try:
        with transaction.atomic():
            cloned_project = Project.objects.create(
                owner=target_user,
                title=title,
                description=description,
                public=False,
                theme=theme,
                background_color=background_color,
                background_pattern=background_pattern,
                wire_color=wire_color,
                wire_style=wire_style,
            )

            source_ids: list[int | None] = []
            cards_to_create: list[Card] = []

            if cards_payload is not None:
                source_cards_by_id = {c.id: c for c in source_project.cards.all()}
                for idx, item in enumerate(cards_payload):
                    if not isinstance(item, dict):
                        raise ValidationError(
                            {"cards": [f"Élément invalide à l'index {idx} (objet attendu)."]}
                        )
                    card_type = _clone_parse_str(
                        item.get("card_type"), Card.CardType.TEXT, "card_type", max_length=20
                    ) or Card.CardType.TEXT
                    if card_type not in valid_card_types:
                        raise ValidationError({"card_type": [f"Type de carte invalide: {card_type}."]})

                    shape = _clone_parse_str(
                        item.get("shape"), Card.CardShape.RECT, "shape", max_length=16
                    ) or Card.CardShape.RECT
                    if shape not in valid_card_shapes:
                        raise ValidationError({"shape": [f"Forme de carte invalide: {shape}."]})

                    raw_text = item.get("text")
                    if raw_text is not None and not isinstance(raw_text, str):
                        raise ValidationError({"text": ["Le texte de la carte doit être une chaîne."]})

                    raw_image_url = item.get("image_url")
                    if raw_image_url is not None and not isinstance(raw_image_url, str):
                        raise ValidationError({"image_url": ["URL d'image invalide."]})

                    item_id: int | None = None
                    if item.get("id") is not None:
                        item_id = _clone_parse_int(item.get("id"), 0, "id")

                    new_card = Card(
                        project=cloned_project,
                        card_type=card_type,
                        shape=shape,
                        text=raw_text or "",
                        image_url=raw_image_url or None,
                        sticker_name=_clone_parse_str(
                            item.get("sticker_name"), "", "sticker_name", max_length=40
                        ),
                        background_color=_clone_parse_color(
                            item.get("background_color"), "", "background_color"
                        ),
                        text_color=_clone_parse_color(item.get("text_color"), "", "text_color"),
                        border_color=_clone_parse_color(
                            item.get("border_color"), "", "border_color"
                        ),
                        border_width=_clone_parse_int(
                            item.get("border_width"), 2, "border_width", min_val=0, max_val=10
                        ),
                        border_radius=_clone_parse_int(
                            item.get("border_radius"), 12, "border_radius", min_val=0, max_val=48
                        ),
                        shadow=_clone_parse_str(item.get("shadow"), "md", "shadow", max_length=16) or "md",
                        text_align=_clone_parse_str(
                            item.get("text_align"), "center", "text_align", max_length=16
                        ) or "center",
                        font_family=_clone_parse_str(
                            item.get("font_family"), "sans", "font_family", max_length=60
                        ) or "sans",
                        font_size=_clone_parse_int(
                            item.get("font_size"), 16, "font_size", min_val=10, max_val=72
                        ),
                        font_bold=bool(item.get("font_bold", False)),
                        font_italic=bool(item.get("font_italic", False)),
                        font_underline=bool(item.get("font_underline", False)),
                        opacity=_clone_parse_float(
                            item.get("opacity"), 1.0, "opacity", min_val=0.1, max_val=1.0
                        ),
                        x=_clone_parse_float(item.get("x"), 0.0, "x"),
                        y=_clone_parse_float(item.get("y"), 0.0, "y"),
                        width=_clone_parse_float(item.get("width"), 120.0, "width"),
                        height=_clone_parse_float(item.get("height"), 100.0, "height"),
                        index=_clone_parse_int(item.get("index"), 10, "index"),
                    )
                    if item_id is not None and item_id in source_cards_by_id:
                        _duplicate_card_image(
                            source_cards_by_id[item_id], new_card, created_image_files
                        )
                    cards_to_create.append(new_card)
                    source_ids.append(item_id)
            else:
                for card in source_project.cards.all():
                    new_card = Card(
                        project=cloned_project,
                        card_type=card.card_type,
                        shape=card.shape,
                        text=card.text,
                        image_url=card.image_url,
                        sticker_name=card.sticker_name,
                        background_color=card.background_color,
                        text_color=card.text_color,
                        border_color=card.border_color,
                        border_width=card.border_width,
                        border_radius=card.border_radius,
                        shadow=card.shadow,
                        text_align=card.text_align,
                        font_family=card.font_family,
                        font_size=card.font_size,
                        font_bold=card.font_bold,
                        font_italic=card.font_italic,
                        font_underline=card.font_underline,
                        opacity=card.opacity,
                        x=card.x,
                        y=card.y,
                        width=card.width,
                        height=card.height,
                        index=card.index,
                    )
                    _duplicate_card_image(card, new_card, created_image_files)
                    cards_to_create.append(new_card)
                    source_ids.append(card.id)

            cloned_cards = Card.objects.bulk_create(cards_to_create) if cards_to_create else []
            id_map: dict[int, int] = {
                src_id: card.id
                for src_id, card in zip(source_ids, cloned_cards)
                if src_id is not None
            }

            wires_to_create: list[Wire] = []
            if wires_payload is not None:
                for idx, item in enumerate(wires_payload):
                    if not isinstance(item, dict):
                        raise ValidationError(
                            {"wires": [f"Élément invalide à l'index {idx} (objet attendu)."]}
                        )
                    raw_from = item.get("fromId")
                    raw_to = item.get("toId")
                    from_key = _clone_parse_int(raw_from, 0, "fromId") if raw_from is not None else None
                    to_key = _clone_parse_int(raw_to, 0, "toId") if raw_to is not None else None
                    from_id = id_map.get(from_key) if from_key is not None else None
                    to_id = id_map.get(to_key) if to_key is not None else None
                    if from_id and to_id:
                        from_side = _clone_parse_str(
                            item.get("fromSide"), Wire.Side.NORTH, "fromSide", max_length=1
                        ) or Wire.Side.NORTH
                        to_side = _clone_parse_str(
                            item.get("toSide"), Wire.Side.NORTH, "toSide", max_length=1
                        ) or Wire.Side.NORTH
                        if from_side not in valid_wire_sides or to_side not in valid_wire_sides:
                            raise ValidationError({"wires": ["Côté de connexion invalide (n, s, e ou w)."]})
                        arrow_mode = _clone_parse_str(
                            item.get("arrow_mode"), "end", "arrow_mode", max_length=16
                        ) or "end"
                        if arrow_mode not in valid_arrow_modes:
                            raise ValidationError(
                                {"arrow_mode": ["Mode de flèche invalide (none, end ou both)."]}
                            )
                        wires_to_create.append(
                            Wire(
                                project=cloned_project,
                                fromId=from_id,
                                fromSide=from_side,
                                toId=to_id,
                                toSide=to_side,
                                color=_clone_parse_color(item.get("color"), "", "color"),
                                style=_clone_parse_str(item.get("style"), "", "style", max_length=16),
                                stroke_width=_clone_parse_int(
                                    item.get("stroke_width"), 3, "stroke_width", min_val=1, max_val=10
                                ),
                                label=_clone_parse_str(item.get("label"), "", "label", max_length=120),
                                arrow_mode=arrow_mode,
                            )
                        )
            else:
                for wire in source_project.wires.all():
                    from_id = id_map.get(wire.fromId) if wire.fromId is not None else None
                    to_id = id_map.get(wire.toId) if wire.toId is not None else None
                    if from_id and to_id:
                        wires_to_create.append(
                            Wire(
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

            cloned_wires = Wire.objects.bulk_create(wires_to_create) if wires_to_create else []
            return cloned_project, cloned_cards, cloned_wires
    except Exception:
        for file_name in created_image_files:
            try:
                if default_storage.exists(file_name):
                    default_storage.delete(file_name)
            except Exception:
                pass
        raise


class SharedProjectDetailView(APIView):
    permission_classes = [permissions.AllowAny]
    authentication_classes = []

    def get(self, request, share_token):
        project = get_object_or_404(
            Project.objects.select_related("owner").prefetch_related(
                "cards__comments", "cards__reactions", "wires"
            ),
            share_token=share_token,
        )
        if not project.share_enabled:
            return Response(
                {"detail": "Le partage de ce projet est désactivé."},
                status=status.HTTP_403_FORBIDDEN,
            )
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
        project = get_object_or_404(
            Project.objects.select_related("owner").prefetch_related(
                _collaborator_memberships_prefetch(),
                "cards__comments",
                "cards__reactions",
                "wires",
            ),
            collab_token=collab_token,
        )
        if not project.collab_enabled:
            return Response(
                {"detail": "La collaboration sur ce projet est désactivée."},
                status=status.HTTP_403_FORBIDDEN,
            )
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
        source = get_object_or_404(
            Project.objects.prefetch_related("cards", "wires"),
            share_token=share_token,
        )
        if not source.share_enabled:
            return Response(
                {"detail": "Le partage de ce projet est désactivé."},
                status=status.HTTP_403_FORBIDDEN,
            )
        override_data = None
        if request.data:
            if not isinstance(request.data, dict):
                return Response(
                    {"detail": "Le corps de la requête doit être un objet JSON."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            override_data = request.data
        cloned_project, cloned_cards, cloned_wires = clone_project_for_user(
            source, request.user, override_data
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
        raw_to_user = request.data.get("to_user")
        if raw_to_user is None or raw_to_user == "":
            return Response(
                {"detail": "Champ 'to_user' requis."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        to_user_id = _parse_int_id(raw_to_user, "to_user")
        target = get_object_or_404(User, pk=to_user_id)
        if target.pk == request.user.pk:
            return Response(
                {"detail": "Vous ne pouvez pas vous ajouter vous-même en ami."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        try:
            with transaction.atomic():
                # Lock both user rows in deterministic PK order to serialize (A,B)/(B,A) races
                list(
                    User.objects.select_for_update()
                    .filter(pk__in=sorted([request.user.pk, target.pk]))
                    .order_by("pk")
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
                        return Response(
                            FriendshipSerializer(existing).data, status=status.HTTP_200_OK
                        )
                    return Response(
                        {"detail": "Une demande d'ami ou une amitié existe déjà."},
                        status=status.HTTP_400_BAD_REQUEST,
                    )

                friendship = Friendship.objects.create(from_user=request.user, to_user=target)
                return Response(
                    FriendshipSerializer(friendship).data, status=status.HTTP_201_CREATED
                )
        except IntegrityError:
            return Response(
                {"detail": "Une demande d'ami ou une amitié existe déjà."},
                status=status.HTTP_400_BAD_REQUEST,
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


MAX_AUTO_SNAPSHOTS_PER_PROJECT = 30
MAX_COMMENT_LENGTH = 2000
MAX_EMOJI_LENGTH = 16


def build_snapshot_data(project: Project) -> dict:
    cards = list(project.cards.all().order_by("index", "id"))
    wires = list(project.wires.all().order_by("id"))
    return {
        "project": {
            "title": project.title,
            "description": project.description,
            "theme": project.theme,
            "background_color": project.background_color,
            "background_pattern": project.background_pattern,
            "wire_color": project.wire_color,
            "wire_style": project.wire_style,
        },
        "cards": [
            {
                "id": c.id,
                "card_type": c.card_type,
                "shape": c.shape,
                "text": c.text,
                "image": c.image.name if c.image else "",
                "image_url": c.image_url,
                "sticker_name": c.sticker_name,
                "background_color": c.background_color,
                "text_color": c.text_color,
                "border_color": c.border_color,
                "border_width": c.border_width,
                "border_radius": c.border_radius,
                "shadow": c.shadow,
                "text_align": c.text_align,
                "font_family": c.font_family,
                "font_size": c.font_size,
                "font_bold": c.font_bold,
                "font_italic": c.font_italic,
                "font_underline": c.font_underline,
                "opacity": c.opacity,
                "x": c.x,
                "y": c.y,
                "width": c.width,
                "height": c.height,
                "index": c.index,
            }
            for c in cards
        ],
        "wires": [
            {
                "id": w.id,
                "fromId": w.fromId,
                "fromSide": w.fromSide,
                "toId": w.toId,
                "toSide": w.toSide,
                "color": w.color,
                "style": w.style,
                "stroke_width": w.stroke_width,
                "label": w.label,
                "arrow_mode": w.arrow_mode,
            }
            for w in wires
        ],
    }


def prune_auto_snapshots(
    project: Project, keep: int = MAX_AUTO_SNAPSHOTS_PER_PROJECT
) -> None:
    stale_ids = list(
        ProjectSnapshot.objects.filter(project=project, is_auto=True)
        .order_by("-created_at", "-id")
        .values_list("id", flat=True)[keep:]
    )
    if stale_ids:
        ProjectSnapshot.objects.filter(id__in=stale_ids).delete()


def create_project_snapshot(
    project: Project,
    *,
    created_by: User | None = None,
    label: str = "",
    is_auto: bool = False,
) -> ProjectSnapshot:
    snapshot = ProjectSnapshot.objects.create(
        project=project,
        created_by=created_by,
        label=label,
        is_auto=is_auto,
        data_json=build_snapshot_data(project),
    )
    if is_auto:
        prune_auto_snapshots(project)
    return snapshot


def _get_accessible_project_or_404(request, project_id: int) -> tuple[Project, str]:
    project = get_object_or_404(Project.objects.select_related("owner"), pk=project_id)
    role = _get_project_role(request, project)
    if role is None:
        raise Http404
    return project, role


def _get_accessible_card_or_404(request, card_id: int) -> tuple[Card, str]:
    card = get_object_or_404(Card.objects.select_related("project"), pk=card_id)
    role = _get_project_role(request, card.project)
    if role is None:
        raise Http404
    return card, role


class ProjectSnapshotListCreateView(APIView):
    permission_classes = [IsAuthenticatedOrCollabToken]

    def get(self, request, project_id):
        project, _ = _get_accessible_project_or_404(request, project_id)
        snapshots = (
            ProjectSnapshot.objects.filter(project=project)
            .select_related("created_by")
            .order_by("-created_at", "-id")
        )
        return Response(
            ProjectSnapshotSerializer(snapshots, many=True).data,
            status=status.HTTP_200_OK,
        )

    def post(self, request, project_id):
        project, role = _get_accessible_project_or_404(request, project_id)
        if role not in ("owner", ProjectCollaborator.Role.EDITOR):
            raise PermissionDenied("Les spectateurs ne peuvent pas créer de snapshot.")

        raw_label = request.data.get("label", "") if isinstance(request.data, dict) else ""
        if raw_label is None:
            raw_label = ""
        if not isinstance(raw_label, str):
            raise ValidationError({"label": ["Chaîne de caractères attendue."]})
        label = raw_label.strip()[:120]

        raw_is_auto = request.data.get("is_auto", False) if isinstance(request.data, dict) else False
        if not isinstance(raw_is_auto, bool):
            raise ValidationError({"is_auto": ["Booléen attendu."]})

        created_by = request.user if request.user.is_authenticated else None
        snapshot = create_project_snapshot(
            project,
            created_by=created_by,
            label=label,
            is_auto=raw_is_auto,
        )
        return Response(
            ProjectSnapshotSerializer(snapshot).data,
            status=status.HTTP_201_CREATED,
        )


class ProjectSnapshotRestoreView(APIView):
    permission_classes = [IsAuthenticatedOrCollabToken]

    def post(self, request, project_id, snap_id):
        project, role = _get_accessible_project_or_404(request, project_id)
        if role not in ("owner", ProjectCollaborator.Role.EDITOR):
            raise PermissionDenied("Les spectateurs ne peuvent pas restaurer un snapshot.")

        snapshot = get_object_or_404(ProjectSnapshot, pk=snap_id, project=project)
        created_by = request.user if request.user.is_authenticated else None

        data = snapshot.data_json if isinstance(snapshot.data_json, dict) else {}
        proj_data = data.get("project") if isinstance(data.get("project"), dict) else {}
        cards_data = data.get("cards") if isinstance(data.get("cards"), list) else []
        wires_data = data.get("wires") if isinstance(data.get("wires"), list) else []

        valid_card_types = {choice[0] for choice in Card.CardType.choices}
        valid_card_shapes = {choice[0] for choice in Card.CardShape.choices}
        valid_wire_sides = {choice[0] for choice in Wire.Side.choices}
        valid_arrow_modes = {"none", "end", "both"}

        with transaction.atomic():
            # 1. Always create an automatic backup of the current state BEFORE restoring
            backup = create_project_snapshot(
                project,
                created_by=created_by,
                label="Auto-backup before restore",
                is_auto=True,
            )

            # 2. Restore project settings / styles
            if isinstance(proj_data.get("title"), str) and proj_data["title"].strip():
                project.title = proj_data["title"]
            if "description" in proj_data and (
                proj_data["description"] is None or isinstance(proj_data["description"], str)
            ):
                project.description = proj_data["description"]
            if isinstance(proj_data.get("theme"), str) and proj_data["theme"]:
                project.theme = proj_data["theme"][:40]
            if "background_color" in proj_data and isinstance(proj_data["background_color"], str):
                project.background_color = proj_data["background_color"][:32]
            if isinstance(proj_data.get("background_pattern"), str) and proj_data["background_pattern"]:
                project.background_pattern = proj_data["background_pattern"][:16]
            if "wire_color" in proj_data and isinstance(proj_data["wire_color"], str):
                project.wire_color = proj_data["wire_color"][:32]
            if isinstance(proj_data.get("wire_style"), str) and proj_data["wire_style"]:
                project.wire_style = proj_data["wire_style"][:16]
            project.save()

            # 3. Replace cards and wires cleanly
            Wire.objects.filter(project=project).delete()
            Card.objects.filter(project=project).delete()

            old_ids: list[int | None] = []
            cards_to_create: list[Card] = []
            for item in cards_data:
                if not isinstance(item, dict):
                    continue
                card_type = item.get("card_type", Card.CardType.TEXT)
                if card_type not in valid_card_types:
                    card_type = Card.CardType.TEXT
                shape = item.get("shape", Card.CardShape.RECT)
                if shape not in valid_card_shapes:
                    shape = Card.CardShape.RECT
                image_name = item.get("image") or ""
                if not isinstance(image_name, str):
                    image_name = ""

                new_card = Card(
                    project=project,
                    card_type=card_type,
                    shape=shape,
                    text=item.get("text") if isinstance(item.get("text"), str) else "",
                    image=image_name or None,
                    image_url=item.get("image_url") if isinstance(item.get("image_url"), str) else None,
                    sticker_name=(item.get("sticker_name") or "")[:40],
                    background_color=(item.get("background_color") or "")[:32],
                    text_color=(item.get("text_color") or "")[:32],
                    border_color=(item.get("border_color") or "")[:32],
                    border_width=int(item.get("border_width", 2)),
                    border_radius=int(item.get("border_radius", 12)),
                    shadow=(item.get("shadow") or "md")[:16],
                    text_align=(item.get("text_align") or "center")[:16],
                    font_family=(item.get("font_family") or "sans")[:60],
                    font_size=int(item.get("font_size", 16)),
                    font_bold=bool(item.get("font_bold", False)),
                    font_italic=bool(item.get("font_italic", False)),
                    font_underline=bool(item.get("font_underline", False)),
                    opacity=float(item.get("opacity", 1.0)),
                    x=float(item.get("x", 0.0)),
                    y=float(item.get("y", 0.0)),
                    width=float(item.get("width", 120.0)),
                    height=float(item.get("height", 100.0)),
                    index=int(item.get("index", 10)),
                )
                cards_to_create.append(new_card)
                raw_old_id = item.get("id")
                old_ids.append(
                    int(raw_old_id)
                    if isinstance(raw_old_id, int) and not isinstance(raw_old_id, bool)
                    else None
                )

            restored_cards = Card.objects.bulk_create(cards_to_create) if cards_to_create else []
            id_map: dict[int, int] = {
                old_id: new_card.id
                for old_id, new_card in zip(old_ids, restored_cards)
                if old_id is not None
            }

            wires_to_create: list[Wire] = []
            for item in wires_data:
                if not isinstance(item, dict):
                    continue
                raw_from = item.get("fromId")
                raw_to = item.get("toId")
                from_id = id_map.get(raw_from) if isinstance(raw_from, int) else None
                to_id = id_map.get(raw_to) if isinstance(raw_to, int) else None
                if from_id is None or to_id is None:
                    continue
                from_side = item.get("fromSide", Wire.Side.NORTH)
                if from_side not in valid_wire_sides:
                    from_side = Wire.Side.NORTH
                to_side = item.get("toSide", Wire.Side.NORTH)
                if to_side not in valid_wire_sides:
                    to_side = Wire.Side.NORTH
                arrow_mode = item.get("arrow_mode", "end")
                if arrow_mode not in valid_arrow_modes:
                    arrow_mode = "end"
                wires_to_create.append(
                    Wire(
                        project=project,
                        fromId=from_id,
                        fromSide=from_side,
                        toId=to_id,
                        toSide=to_side,
                        color=(item.get("color") or "")[:32],
                        style=(item.get("style") or "")[:16],
                        stroke_width=int(item.get("stroke_width", 3)),
                        label=(item.get("label") or "")[:120],
                        arrow_mode=arrow_mode,
                    )
                )

            if wires_to_create:
                Wire.objects.bulk_create(wires_to_create)

            touch_project(project.id)

        refreshed_project = (
            Project.objects.select_related("owner")
            .prefetch_related(
                _collaborator_memberships_prefetch(),
                "cards__comments",
                "cards__reactions",
                "wires",
            )
            .get(pk=project.id)
        )
        payload = {
            "project": ProjectSerializer(refreshed_project, context={"request": request}).data,
            "cards": CardSerializer(
                refreshed_project.cards.all(), many=True, context={"request": request}
            ).data,
            "wires": WireSerializer(
                refreshed_project.wires.all(), many=True, context={"request": request}
            ).data,
            "snapshot_id": snapshot.id,
            "backup_snapshot_id": backup.id,
        }
        broadcast_project_event(refreshed_project, "project_restored", payload)
        return Response(payload, status=status.HTTP_200_OK)


class CardCommentListCreateView(APIView):
    def get_permissions(self):
        if self.request.method == "GET":
            return [IsAuthenticatedOrCollabToken()]
        return [permissions.IsAuthenticated()]

    def get(self, request, card_id):
        card, _ = _get_accessible_card_or_404(request, card_id)
        comments = (
            CardComment.objects.filter(card=card)
            .select_related("author")
            .order_by("created_at", "id")
        )
        return Response(
            CardCommentSerializer(comments, many=True).data,
            status=status.HTTP_200_OK,
        )

    def post(self, request, card_id):
        card, _ = _get_accessible_card_or_404(request, card_id)
        raw_content = request.data.get("content") if isinstance(request.data, dict) else None
        if not isinstance(raw_content, str) or not raw_content.strip():
            raise ValidationError({"content": ["Le commentaire ne peut pas être vide."]})
        cleaned = raw_content.strip()
        if len(cleaned) > MAX_COMMENT_LENGTH:
            raise ValidationError(
                {"content": [f"Le commentaire ne doit pas dépasser {MAX_COMMENT_LENGTH} caractères."]}
            )
        comment = CardComment.objects.create(
            card=card,
            author=request.user,
            content=cleaned,
        )
        serialized = CardCommentSerializer(comment).data
        broadcast_project_event(card.project, "comment_created", serialized)
        return Response(serialized, status=status.HTTP_201_CREATED)


class CardCommentDeleteView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def delete(self, request, card_id, comment_id):
        card, _ = _get_accessible_card_or_404(request, card_id)
        comment = get_object_or_404(CardComment, pk=comment_id, card=card)
        if comment.author_id != request.user.id and card.project.owner_id != request.user.id:
            raise PermissionDenied(
                "Seul l'auteur du commentaire ou le propriétaire du projet peut le supprimer."
            )
        comment.delete()
        broadcast_project_event(
            card.project,
            "comment_deleted",
            {"id": comment_id, "card": card.id, "card_id": card.id},
        )
        return Response(status=status.HTTP_204_NO_CONTENT)


class CardCommentResolveView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, card_id, comment_id):
        card, role = _get_accessible_card_or_404(request, card_id)
        comment = get_object_or_404(
            CardComment.objects.select_related("author"), pk=comment_id, card=card
        )
        if (
            role not in ("owner", ProjectCollaborator.Role.EDITOR)
            and comment.author_id != request.user.id
        ):
            raise PermissionDenied("Vous n'avez pas la permission de résoudre ce commentaire.")

        if isinstance(request.data, dict) and "resolved" in request.data:
            raw_resolved = request.data.get("resolved")
            if not isinstance(raw_resolved, bool):
                raise ValidationError({"resolved": ["Booléen attendu."]})
            comment.resolved = raw_resolved
        else:
            comment.resolved = True

        comment.save(update_fields=["resolved"])
        serialized = CardCommentSerializer(comment).data
        broadcast_project_event(card.project, "comment_resolved", serialized)
        return Response(serialized, status=status.HTTP_200_OK)


class CardReactionToggleView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, card_id):
        card, _ = _get_accessible_card_or_404(request, card_id)
        raw_emoji = request.data.get("emoji") if isinstance(request.data, dict) else None
        if not isinstance(raw_emoji, str) or not raw_emoji.strip():
            raise ValidationError({"emoji": ["Emoji requis."]})
        emoji = raw_emoji.strip()
        if len(emoji) > MAX_EMOJI_LENGTH:
            raise ValidationError(
                {"emoji": [f"L'emoji ne doit pas dépasser {MAX_EMOJI_LENGTH} caractères."]}
            )

        with transaction.atomic():
            existing = CardReaction.objects.filter(
                card=card, user=request.user, emoji=emoji
            ).first()
            if existing is not None:
                existing.delete()
                reacted = False
            else:
                CardReaction.objects.create(card=card, user=request.user, emoji=emoji)
                reacted = True

        all_reactions = list(CardReaction.objects.filter(card=card))
        summary = build_card_reactions_summary(all_reactions, request.user.id)
        broadcast_project_event(
            card.project,
            "reaction_toggled",
            {
                "card": card.id,
                "card_id": card.id,
                "emoji": emoji,
                "user_id": request.user.id,
                "reacted": reacted,
                "reactions": [
                    {"emoji": item["emoji"], "count": item["count"]}
                    for item in summary
                ],
            },
        )
        return Response(summary, status=status.HTTP_200_OK)
