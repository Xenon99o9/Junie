from django.contrib import admin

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


@admin.register(Project)
class ProjectAdmin(admin.ModelAdmin):
    list_display = ("id", "title", "owner", "public", "share_enabled", "collab_enabled", "theme", "updated_at")
    list_filter = ("public", "share_enabled", "collab_enabled", "theme", "background_pattern", "wire_style")
    search_fields = ("title", "description", "owner__username", "owner__email")
    readonly_fields = ("share_token", "collab_token", "updated_at")


@admin.register(ProjectCollaborator)
class ProjectCollaboratorAdmin(admin.ModelAdmin):
    list_display = ("id", "project", "user", "role", "created_at")
    list_filter = ("role",)
    search_fields = ("project__title", "user__username")


@admin.register(Card)
class CardAdmin(admin.ModelAdmin):
    list_display = ("id", "project", "card_type", "shape", "text", "x", "y", "index")
    list_filter = ("card_type", "shape")
    search_fields = ("text", "sticker_name", "project__title")


@admin.register(Wire)
class WireAdmin(admin.ModelAdmin):
    list_display = ("id", "project", "fromId", "fromSide", "toId", "toSide", "arrow_mode")
    list_filter = ("arrow_mode", "style")
    search_fields = ("label", "project__title")


@admin.register(Friendship)
class FriendshipAdmin(admin.ModelAdmin):
    list_display = ("id", "from_user", "to_user", "status", "created_at")
    list_filter = ("status",)
    search_fields = ("from_user__username", "to_user__username")


@admin.register(ProjectSnapshot)
class ProjectSnapshotAdmin(admin.ModelAdmin):
    list_display = ("id", "project", "label", "is_auto", "created_by", "created_at")
    list_filter = ("is_auto",)
    search_fields = ("label", "project__title", "created_by__username")
    readonly_fields = ("created_at",)


@admin.register(CardComment)
class CardCommentAdmin(admin.ModelAdmin):
    list_display = ("id", "card", "author", "resolved", "created_at")
    list_filter = ("resolved",)
    search_fields = ("content", "author__username", "card__text")
    readonly_fields = ("created_at",)


@admin.register(CardReaction)
class CardReactionAdmin(admin.ModelAdmin):
    list_display = ("id", "card", "user", "emoji")
    list_filter = ("emoji",)
    search_fields = ("user__username", "emoji")

