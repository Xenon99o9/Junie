from django.contrib.auth.models import Group, User
from django.contrib.auth.password_validation import validate_password
from rest_framework import serializers
from rest_framework_simplejwt.serializers import TokenObtainPairSerializer
from .models import Project, Card, Wire, Friendship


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


class ProjectSerializer(serializers.ModelSerializer):
    owner_info = SoftUserSerializer(source='owner', read_only=True)
    collaborators = SoftUserSerializer(many=True, read_only=True)
    collaborator_ids = serializers.PrimaryKeyRelatedField(
        source='collaborators',
        queryset=User.objects.all(),
        many=True,
        write_only=True,
        required=False,
    )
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
            'collaborator_ids',
            'title',
            'description',
            'public',
            'theme',
            'background_color',
            'background_pattern',
            'wire_color',
            'wire_style',
            'share_token',
            'collab_token',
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
            'share_token',
            'collab_token',
            'updated_at',
            'cards_count',
            'wires_count',
            'preview_cards',
            'preview_wires',
        ]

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
            collab_token = request.headers.get("X-Collab-Token")
            if collab_token and str(project.collab_token) == collab_token.strip():
                return project
            if (
                not request.user.is_authenticated
                or (
                    project.owner != request.user
                    and not project.collaborators.filter(pk=request.user.pk).exists()
                )
            ):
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
            collab_token = request.headers.get("X-Collab-Token")
            if collab_token and str(project.collab_token) == collab_token.strip():
                return project
            if (
                not request.user.is_authenticated
                or (
                    project.owner != request.user
                    and not project.collaborators.filter(pk=request.user.pk).exists()
                )
            ):
                raise serializers.ValidationError("Vous n'avez pas accès à ce projet.")
        return project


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
        return User.objects.create_user(
            username=validated_data['username'],
            email=validated_data['email'],
            password=validated_data['password'],
        )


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