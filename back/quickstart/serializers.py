import re

from django.contrib.auth.models import Group, User
from django.contrib.auth.password_validation import validate_password
from django.db import IntegrityError, transaction
from rest_framework import serializers
from rest_framework.exceptions import PermissionDenied
from rest_framework_simplejwt.serializers import TokenObtainPairSerializer
from .models import Project, ProjectCollaborator, Card, Wire, Friendship

HEX_COLOR_RE = re.compile(r"^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$")
CSS_FUNC_COLOR_RE = re.compile(
    r"^(?:rgba?|hsla?)\(\s*[0-9.%\s,/+-]+(?:deg|rad|grad|turn)?[0-9.%\s,/+-]*\)$",
    re.IGNORECASE,
)
CSS_NAMED_COLOR_RE = re.compile(r"^[a-zA-Z]{3,20}$")


def validate_css_color(value: str) -> str:
    if value is None:
        return ""
    cleaned = str(value).strip()
    if not cleaned:
        return ""
    if (
        HEX_COLOR_RE.match(cleaned)
        or CSS_FUNC_COLOR_RE.match(cleaned)
        or CSS_NAMED_COLOR_RE.match(cleaned)
    ):
        return cleaned
    raise serializers.ValidationError(
        "Couleur invalide (utilisez un code hexadécimal #RGB/#RRGGBB/#RRGGBBAA ou une couleur CSS valide)."
    )


class UserSerializer(serializers.HyperlinkedModelSerializer):
    class Meta:
        model = User
        fields = ["url", "username", "email", "groups"]


class SoftUserSerializer(serializers.ModelSerializer):
    class Meta:
        model = User
        fields = ("id", "username")
        read_only_fields = ("id", "username")


class FriendshipSerializer(serializers.ModelSerializer):
    from_user = SoftUserSerializer(read_only=True)
    to_user = SoftUserSerializer(read_only=True)

    class Meta:
        model = Friendship
        fields = ("id", "from_user", "to_user", "status", "created_at")
        read_only_fields = fields


class GroupSerializer(serializers.HyperlinkedModelSerializer):
    class Meta:
        model = Group
        fields = ["url", "name"]


class CollaboratorRolesField(serializers.Field):
    """Reads/writes project collaborator roles as [{user_id, username, role}]."""

    def to_representation(self, value):
        return [
            {
                "user_id": m.user_id,
                "username": m.user.username,
                "role": m.role,
            }
            for m in value.all()
        ]

    def to_internal_value(self, data):
        if not isinstance(data, list):
            raise serializers.ValidationError("Une liste d'objets {user_id, role} est attendue.")
        valid_roles = {choice[0] for choice in ProjectCollaborator.Role.choices}
        parsed: dict[int, str] = {}
        for idx, item in enumerate(data):
            if not isinstance(item, dict):
                raise serializers.ValidationError(
                    f"Élément invalide à l'index {idx} (objet attendu)."
                )
            raw_uid = item.get("user_id")
            if raw_uid is None or isinstance(raw_uid, bool):
                raise serializers.ValidationError(
                    f"user_id invalide à l'index {idx}."
                )
            try:
                uid = int(raw_uid)
            except (TypeError, ValueError) as exc:
                raise serializers.ValidationError(
                    f"user_id invalide à l'index {idx}."
                ) from exc
            role = item.get("role", ProjectCollaborator.Role.EDITOR)
            if not isinstance(role, str) or role not in valid_roles:
                raise serializers.ValidationError(
                    f"Rôle invalide à l'index {idx} (valeurs autorisées: viewer, editor)."
                )
            parsed[uid] = role

        if parsed:
            existing_ids = set(
                User.objects.filter(pk__in=parsed.keys()).values_list("pk", flat=True)
            )
            missing = [uid for uid in parsed.keys() if uid not in existing_ids]
            if missing:
                raise serializers.ValidationError(
                    f"Utilisateur(s) introuvable(s): {missing}."
                )

        return list(parsed.items())


class ProjectSerializer(serializers.ModelSerializer):
    owner_info = SoftUserSerializer(source='owner', read_only=True)
    collaborators = serializers.SerializerMethodField()
    collaborator_roles = CollaboratorRolesField(
        source='collaborator_memberships',
        required=False,
    )
    collaborator_ids = serializers.PrimaryKeyRelatedField(
        queryset=User.objects.all(),
        many=True,
        write_only=True,
        required=False,
    )
    my_role = serializers.SerializerMethodField()
    preview_cards = serializers.SerializerMethodField()
    preview_wires = serializers.SerializerMethodField()
    cards_count = serializers.SerializerMethodField()
    wires_count = serializers.SerializerMethodField()

    class Meta:
        model = Project
        fields = [
            'id',
            'owner',
            'owner_info',
            'collaborators',
            'collaborator_roles',
            'collaborator_ids',
            'my_role',
            'title',
            'description',
            'public',
            'theme',
            'background_color',
            'background_pattern',
            'wire_color',
            'wire_style',
            'share_token',
            'share_enabled',
            'collab_token',
            'collab_enabled',
            'updated_at',
            'cards_count',
            'wires_count',
            'preview_cards',
            'preview_wires',
        ]
        read_only_fields = [
            'owner',
            'owner_info',
            'collaborators',
            'my_role',
            'share_token',
            'collab_token',
            'updated_at',
            'cards_count',
            'wires_count',
            'preview_cards',
            'preview_wires',
        ]

    def get_collaborators(self, obj):
        return [
            {
                'id': m.user_id,
                'username': m.user.username,
                'role': m.role,
            }
            for m in obj.collaborator_memberships.all()
        ]

    def get_my_role(self, obj):
        request = self.context.get("request")
        if request is None:
            return None
        user = getattr(request, "user", None)
        if user and user.is_authenticated and obj.owner_id == user.id:
            return "owner"
        collab_token = (request.headers.get("X-Collab-Token") or "").strip()
        if collab_token and obj.collab_enabled and str(obj.collab_token) == collab_token:
            return ProjectCollaborator.Role.EDITOR
        if user and user.is_authenticated:
            for membership in obj.collaborator_memberships.all():
                if membership.user_id == user.id:
                    return membership.role
        if obj.public:
            return ProjectCollaborator.Role.VIEWER
        return None

    def _sync_collaborators(
        self,
        project: Project,
        *,
        role_entries=None,
        user_list=None,
    ) -> None:
        if role_entries is not None:
            target_map = {uid: role for uid, role in role_entries}
            existing = {
                m.user_id: m
                for m in ProjectCollaborator.objects.filter(project=project)
            }
            to_delete = [uid for uid in existing if uid not in target_map]
            if to_delete:
                ProjectCollaborator.objects.filter(
                    project=project, user_id__in=to_delete
                ).delete()
            to_create = []
            for uid, role in target_map.items():
                if uid in existing:
                    if existing[uid].role != role:
                        existing[uid].role = role
                        existing[uid].save(update_fields=["role"])
                else:
                    to_create.append(
                        ProjectCollaborator(project=project, user_id=uid, role=role)
                    )
            if to_create:
                ProjectCollaborator.objects.bulk_create(to_create)
            if hasattr(project, "_prefetched_objects_cache"):
                project._prefetched_objects_cache.pop("collaborator_memberships", None)
                project._prefetched_objects_cache.pop("collaborators", None)
        elif user_list is not None:
            target_ids = {u.id for u in user_list}
            existing_ids = set(
                ProjectCollaborator.objects.filter(project=project).values_list(
                    "user_id", flat=True
                )
            )
            to_delete = existing_ids - target_ids
            if to_delete:
                ProjectCollaborator.objects.filter(
                    project=project, user_id__in=to_delete
                ).delete()
            to_create = [
                ProjectCollaborator(
                    project=project,
                    user_id=uid,
                    role=ProjectCollaborator.Role.EDITOR,
                )
                for uid in (target_ids - existing_ids)
            ]
            if to_create:
                ProjectCollaborator.objects.bulk_create(to_create)
            if hasattr(project, "_prefetched_objects_cache"):
                project._prefetched_objects_cache.pop("collaborator_memberships", None)
                project._prefetched_objects_cache.pop("collaborators", None)

    def create(self, validated_data):
        role_entries = validated_data.pop("collaborator_memberships", None)
        user_list = validated_data.pop("collaborator_ids", None)
        project = super().create(validated_data)
        self._sync_collaborators(
            project, role_entries=role_entries, user_list=user_list
        )
        return project

    def update(self, instance, validated_data):
        role_entries = validated_data.pop("collaborator_memberships", None)
        user_list = validated_data.pop("collaborator_ids", None)
        project = super().update(instance, validated_data)
        self._sync_collaborators(
            project, role_entries=role_entries, user_list=user_list
        )
        return project

    def validate_background_color(self, value):
        return validate_css_color(value)

    def validate_wire_color(self, value):
        return validate_css_color(value)

    def get_cards_count(self, obj):
        return len(obj.cards.all())

    def get_wires_count(self, obj):
        return len(obj.wires.all())

    def get_preview_cards(self, obj):
        cards = sorted(obj.cards.all(), key=lambda c: c.index)[:60]
        return [
            {
                'id': c.id,
                'card_type': c.card_type,
                'text': (c.text or '')[:80],
                'sticker_name': c.sticker_name,
                'background_color': c.background_color,
                'border_color': c.border_color,
                'border_radius': c.border_radius,
                'text_color': c.text_color,
                'x': c.x,
                'y': c.y,
                'width': c.width,
                'height': c.height,
                'index': c.index,
            }
            for c in cards
        ]

    def get_preview_wires(self, obj):
        wires = list(obj.wires.all())[:80]
        return [
            {
                'id': w.id,
                'fromId': w.fromId,
                'fromSide': w.fromSide,
                'toId': w.toId,
                'toSide': w.toSide,
                'color': w.color,
                'style': w.style,
                'arrow_mode': w.arrow_mode,
            }
            for w in wires
        ]


class ProjectPublicSerializer(ProjectSerializer):
    """Public/read-only project representation excluding collab_token and private fields."""

    class Meta(ProjectSerializer.Meta):
        fields = [
            'id',
            'owner',
            'owner_info',
            'title',
            'description',
            'public',
            'theme',
            'background_color',
            'background_pattern',
            'wire_color',
            'wire_style',
            'share_token',
            'updated_at',
            'cards_count',
            'wires_count',
            'preview_cards',
            'preview_wires',
        ]
        read_only_fields = fields


MAX_IMAGE_SIZE_BYTES = 5 * 1024 * 1024
ALLOWED_IMAGE_CONTENT_TYPES = {"image/jpeg", "image/png", "image/webp", "image/gif"}


class CardSerializer(serializers.ModelSerializer):
    class Meta:
        model = Card
        fields = [
            'id',
            'project',
            'card_type',
            'text',
            'image',
            'image_url',
            'sticker_name',
            'background_color',
            'text_color',
            'border_color',
            'border_width',
            'border_radius',
            'shadow',
            'text_align',
            'font_family',
            'font_size',
            'font_bold',
            'font_italic',
            'font_underline',
            'opacity',
            'x',
            'y',
            'width',
            'height',
            'index',
        ]

    def validate_project(self, project):
        request = self.context.get("request")
        if request:
            collab_token = (request.headers.get("X-Collab-Token") or "").strip()
            if collab_token and project.collab_enabled and str(project.collab_token) == collab_token:
                return project
            if request.user.is_authenticated:
                if project.owner_id == request.user.id:
                    return project
                membership = (
                    ProjectCollaborator.objects.filter(project=project, user=request.user)
                    .only("role")
                    .first()
                )
                if membership is not None:
                    if membership.role == ProjectCollaborator.Role.EDITOR:
                        return project
                    raise PermissionDenied("Les spectateurs ne peuvent pas modifier ce projet.")
            raise serializers.ValidationError("Vous n'avez pas accès à ce projet.")
        return project

    def validate_image(self, image):
        if image is None:
            return image
        if image.size > MAX_IMAGE_SIZE_BYTES:
            raise serializers.ValidationError("L'image ne doit pas dépasser 5 Mo.")
        content_type = getattr(image, "content_type", None)
        if content_type and content_type not in ALLOWED_IMAGE_CONTENT_TYPES:
            raise serializers.ValidationError(
                "Format d'image non supporté (JPEG, PNG, WebP ou GIF uniquement)."
            )
        return image

    def validate_background_color(self, value):
        return validate_css_color(value)

    def validate_text_color(self, value):
        return validate_css_color(value)

    def validate_border_color(self, value):
        return validate_css_color(value)

    def validate_opacity(self, value):
        if not 0.1 <= value <= 1.0:
            raise serializers.ValidationError("La transparence doit être comprise entre 0.1 et 1.0.")
        return value

    def validate_font_size(self, value):
        if not 10 <= value <= 72:
            raise serializers.ValidationError("La taille du texte doit être comprise entre 10 et 72.")
        return value

    def validate_border_width(self, value):
        if not 0 <= value <= 10:
            raise serializers.ValidationError("L'épaisseur de bordure doit être comprise entre 0 et 10.")
        return value

    def validate_border_radius(self, value):
        if not 0 <= value <= 48:
            raise serializers.ValidationError("L'arrondi doit être compris entre 0 et 48.")
        return value


class WireSerializer(serializers.ModelSerializer):
    class Meta:
        model = Wire
        fields = [
            'id',
            'project',
            'fromId',
            'fromSide',
            'toId',
            'toSide',
            'color',
            'style',
            'stroke_width',
            'label',
            'arrow_mode',
        ]

    def validate_color(self, value):
        return validate_css_color(value)

    def validate_arrow_mode(self, value):
        if value not in {"none", "end", "both"}:
            raise serializers.ValidationError("Mode de flèche invalide (none, end ou both).")
        return value

    def validate_stroke_width(self, value):
        if not 1 <= value <= 10:
            raise serializers.ValidationError("L'épaisseur du fil doit être comprise entre 1 et 10.")
        return value

    def validate_project(self, project):
        request = self.context.get("request")
        if request:
            collab_token = (request.headers.get("X-Collab-Token") or "").strip()
            if collab_token and project.collab_enabled and str(project.collab_token) == collab_token:
                return project
            if request.user.is_authenticated:
                if project.owner_id == request.user.id:
                    return project
                membership = (
                    ProjectCollaborator.objects.filter(project=project, user=request.user)
                    .only("role")
                    .first()
                )
                if membership is not None:
                    if membership.role == ProjectCollaborator.Role.EDITOR:
                        return project
                    raise PermissionDenied("Les spectateurs ne peuvent pas modifier ce projet.")
            raise serializers.ValidationError("Vous n'avez pas accès à ce projet.")
        return project

    def validate(self, attrs):
        project = attrs.get("project") or (self.instance.project if self.instance else None)
        from_id = attrs.get("fromId", self.instance.fromId if self.instance else None)
        to_id = attrs.get("toId", self.instance.toId if self.instance else None)

        errors = {}
        if from_id is None:
            errors["fromId"] = ["La carte source est requise."]
        if to_id is None:
            errors["toId"] = ["La carte cible est requise."]
        if errors:
            raise serializers.ValidationError(errors)

        if project is not None:
            existing_ids = set(
                Card.objects.filter(project=project, pk__in=[from_id, to_id]).values_list(
                    "pk", flat=True
                )
            )
            if from_id not in existing_ids:
                errors["fromId"] = ["La carte source n'existe pas dans ce projet."]
            if to_id not in existing_ids:
                errors["toId"] = ["La carte cible n'existe pas dans ce projet."]
            if errors:
                raise serializers.ValidationError(errors)

        return attrs


class RegisterSerializer(serializers.ModelSerializer):
    email = serializers.EmailField(required=True, allow_blank=False)

    class Meta:
        model = User
        fields = ('username', 'email', 'password')
        extra_kwargs = {'password': {'write_only': True}}

    def validate_email(self, value):
        normalized = value.strip().lower()
        if User.objects.filter(email__iexact=normalized).exists():
            raise serializers.ValidationError("Cette adresse email est déjà utilisée.")
        return normalized

    def validate_password(self, value):
        validate_password(value)
        return value

    def create(self, validated_data):
        try:
            with transaction.atomic():
                if User.objects.filter(email__iexact=validated_data['email']).exists():
                    raise serializers.ValidationError(
                        {"email": ["Cette adresse email est déjà utilisée."]}
                    )
                return User.objects.create_user(
                    username=validated_data['username'],
                    email=validated_data['email'],
                    password=validated_data['password'],
                )
        except IntegrityError as exc:
            if User.objects.filter(email__iexact=validated_data['email']).exists():
                raise serializers.ValidationError(
                    {"email": ["Cette adresse email est déjà utilisée."]}
                ) from exc
            raise serializers.ValidationError(
                {"username": ["Ce nom d'utilisateur est déjà utilisé."]}
            ) from exc


class EmailOrUsernameTokenObtainPairSerializer(TokenObtainPairSerializer):
    def validate(self, attrs):
        identifier = (attrs.get(self.username_field) or "").strip()
        if "@" in identifier:
            user = User.objects.filter(email__iexact=identifier).first()
            if user is not None:
                attrs[self.username_field] = user.get_username()
        return super().validate(attrs)


class ProfileSerializer(serializers.ModelSerializer):
    email = serializers.EmailField(required=True, allow_blank=False)

    class Meta:
        model = User
        fields = ("id", "username", "email")
        read_only_fields = ("id",)

    def validate_email(self, value):
        normalized = value.strip().lower()
        qs = User.objects.filter(email__iexact=normalized)
        if self.instance is not None:
            qs = qs.exclude(pk=self.instance.pk)
        if qs.exists():
            raise serializers.ValidationError("Cette adresse email est déjà utilisée.")
        return normalized

    def update(self, instance, validated_data):
        email = validated_data.get("email")
        try:
            with transaction.atomic():
                if email is not None:
                    if (
                        User.objects.filter(email__iexact=email)
                        .exclude(pk=instance.pk)
                        .exists()
                    ):
                        raise serializers.ValidationError(
                            {"email": ["Cette adresse email est déjà utilisée."]}
                        )
                return super().update(instance, validated_data)
        except IntegrityError as exc:
            if (
                email is not None
                and User.objects.filter(email__iexact=email)
                .exclude(pk=instance.pk)
                .exists()
            ):
                raise serializers.ValidationError(
                    {"email": ["Cette adresse email est déjà utilisée."]}
                ) from exc
            raise serializers.ValidationError(
                {"username": ["Ce nom d'utilisateur est déjà utilisé."]}
            ) from exc


class ChangePasswordSerializer(serializers.Serializer):
    old_password = serializers.CharField(write_only=True, required=False, allow_blank=True)
    new_password = serializers.CharField(write_only=True, required=True)

    def validate_new_password(self, value):
        validate_password(value, user=self.context["request"].user)
        return value

    def validate(self, attrs):
        user = self.context["request"].user
        if user.has_usable_password():
            old_password = attrs.get("old_password") or ""
            if not old_password:
                raise serializers.ValidationError(
                    {"old_password": ["Ce champ est obligatoire."]}
                )
            if not user.check_password(old_password):
                raise serializers.ValidationError(
                    {"old_password": ["Mot de passe actuel incorrect."]}
                )
        return attrs