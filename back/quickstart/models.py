import uuid
from django.db import models
from django.contrib.auth.models import User
# Create your models here.

class Project(models.Model):

    owner = models.ForeignKey(
        User, 
        on_delete=models.CASCADE, 
        related_name='projects',
        null=True 
    )
    collaborators = models.ManyToManyField(
        User,
        through='ProjectCollaborator',
        related_name='collaborating_projects',
        blank=True,
    )

    title = models.TextField()
    description = models.TextField(null=True, blank=True)
    public = models.BooleanField(default=False)
    theme = models.CharField(max_length=40, default='junie')
    background_color = models.CharField(max_length=32, blank=True, default='')
    background_pattern = models.CharField(max_length=16, default='dots')
    wire_color = models.CharField(max_length=32, blank=True, default='')
    wire_style = models.CharField(max_length=16, default='curved')
    share_token = models.UUIDField(default=uuid.uuid4, unique=True, editable=False)
    share_enabled = models.BooleanField(default=True)
    collab_token = models.UUIDField(default=uuid.uuid4, unique=True, editable=False)
    collab_enabled = models.BooleanField(default=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        indexes = [
            models.Index(fields=['owner', 'updated_at'], name='project_owner_updated_idx'),
            models.Index(fields=['public'], name='project_public_idx'),
        ]

    def __str__(self):
        return self.title


class ProjectCollaborator(models.Model):
    class Role(models.TextChoices):
        VIEWER = 'viewer', 'Viewer'
        EDITOR = 'editor', 'Editor'

    project = models.ForeignKey(
        Project,
        on_delete=models.CASCADE,
        related_name='collaborator_memberships',
    )
    user = models.ForeignKey(
        User,
        on_delete=models.CASCADE,
        related_name='project_memberships',
    )
    role = models.CharField(
        max_length=16,
        choices=Role.choices,
        default=Role.EDITOR,
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        unique_together = ('project', 'user')
        indexes = [
            models.Index(fields=['project', 'role'], name='proj_collab_proj_role_idx'),
        ]

    def __str__(self):
        return f"{self.user.username} on {self.project.title} ({self.role})"


class Card(models.Model):
    class CardType(models.TextChoices):
        TEXT = 'text', 'Text'
        IMAGE = 'image', 'Image'
        IMAGE_TEXT = 'image_text', 'Image + Text'
        STICKER = 'sticker', 'Sticker'
        FRAME = 'frame', 'Frame'

    class CardShape(models.TextChoices):
        RECT = 'rect', 'Rectangle'
        DIAMOND = 'diamond', 'Diamond'
        PILL = 'pill', 'Pill'
        CIRCLE = 'circle', 'Circle'

    project = models.ForeignKey(
        Project,
        on_delete=models.CASCADE,
        related_name='cards',
    )

    card_type = models.CharField(
        max_length=20,
        choices=CardType.choices,
        default=CardType.TEXT,
    )
    shape = models.CharField(
        max_length=16,
        choices=CardShape.choices,
        default=CardShape.RECT,
    )
    text = models.TextField(null=True, blank=True)
    image = models.ImageField(upload_to='cards/', null=True, blank=True)
    image_url = models.URLField(max_length=1000, null=True, blank=True)
    sticker_name = models.CharField(max_length=40, blank=True, default='')
    background_color = models.CharField(max_length=32, blank=True, default='')
    text_color = models.CharField(max_length=32, blank=True, default='')
    border_color = models.CharField(max_length=32, blank=True, default='')
    border_width = models.IntegerField(default=2)
    border_radius = models.IntegerField(default=12)
    shadow = models.CharField(max_length=16, default='md')
    text_align = models.CharField(max_length=16, default='center')
    font_family = models.CharField(max_length=60, default='sans')
    font_size = models.IntegerField(default=16)
    font_bold = models.BooleanField(default=False)
    font_italic = models.BooleanField(default=False)
    font_underline = models.BooleanField(default=False)
    opacity = models.FloatField(default=1.0)
    x = models.FloatField()
    y = models.FloatField()
    width = models.FloatField()
    height = models.FloatField()
    index = models.IntegerField()

    def __str__(self):
        return self.text or f"Card #{self.pk} ({self.card_type})"


class Wire(models.Model):
    class Side(models.TextChoices):
        NORTH = 'n', 'North'
        SOUTH = 's', 'South'
        EAST = 'e', 'East'
        WEST = 'w', 'West'

    project = models.ForeignKey(
        Project,
        on_delete=models.CASCADE,
        related_name='wires',
    )

    fromId = models.IntegerField(null=True)
    toId = models.IntegerField(null=True)

    fromSide = models.CharField(max_length=1, choices=Side.choices, default=Side.NORTH)
    toSide = models.CharField(max_length=1, choices=Side.choices, default=Side.NORTH)
    color = models.CharField(max_length=32, blank=True, default='')
    style = models.CharField(max_length=16, blank=True, default='')
    stroke_width = models.IntegerField(default=3)
    label = models.CharField(max_length=120, blank=True, default='')
    arrow_mode = models.CharField(max_length=16, default='end')


class Friendship(models.Model):
    class Status(models.TextChoices):
        PENDING = 'pending', 'Pending'
        ACCEPTED = 'accepted', 'Accepted'

    from_user = models.ForeignKey(
        User,
        on_delete=models.CASCADE,
        related_name='friend_requests_sent',
    )
    to_user = models.ForeignKey(
        User,
        on_delete=models.CASCADE,
        related_name='friend_requests_received',
    )
    status = models.CharField(
        max_length=16,
        choices=Status.choices,
        default=Status.PENDING,
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        unique_together = ('from_user', 'to_user')
        indexes = [
            models.Index(fields=['to_user', 'status'], name='friendship_to_user_status_idx'),
        ]

    def __str__(self):
        return f"{self.from_user.username} -> {self.to_user.username} ({self.status})"


class ProjectSnapshot(models.Model):
    project = models.ForeignKey(
        Project,
        on_delete=models.CASCADE,
        related_name='snapshots',
    )
    created_by = models.ForeignKey(
        User,
        on_delete=models.SET_NULL,
        related_name='project_snapshots',
        null=True,
        blank=True,
    )
    label = models.CharField(max_length=120, blank=True, default='')
    is_auto = models.BooleanField(default=False)
    data_json = models.JSONField(default=dict)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-created_at', '-id']
        indexes = [
            models.Index(fields=['project', '-created_at'], name='snapshot_proj_created_idx'),
        ]

    def __str__(self):
        kind = 'auto' if self.is_auto else 'named'
        return f"Snapshot #{self.pk} ({kind}) on {self.project.title}"


class CardComment(models.Model):
    card = models.ForeignKey(
        Card,
        on_delete=models.CASCADE,
        related_name='comments',
    )
    author = models.ForeignKey(
        User,
        on_delete=models.CASCADE,
        related_name='card_comments',
    )
    content = models.TextField()
    resolved = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['created_at', 'id']
        indexes = [
            models.Index(fields=['card', 'created_at'], name='comment_card_created_idx'),
            models.Index(fields=['card', 'resolved'], name='comment_card_resolved_idx'),
        ]

    def __str__(self):
        return f"Comment #{self.pk} by {self.author.username} on Card #{self.card_id}"


class CardReaction(models.Model):
    card = models.ForeignKey(
        Card,
        on_delete=models.CASCADE,
        related_name='reactions',
    )
    user = models.ForeignKey(
        User,
        on_delete=models.CASCADE,
        related_name='card_reactions',
    )
    emoji = models.CharField(max_length=16)

    class Meta:
        unique_together = ('card', 'user', 'emoji')
        indexes = [
            models.Index(fields=['card', 'emoji'], name='reaction_card_emoji_idx'),
        ]

    def __str__(self):
        return f"{self.user.username} {self.emoji} on Card #{self.card_id}"
