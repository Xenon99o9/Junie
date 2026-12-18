from django.contrib import admin

from .models import Card, Friendship, Project, Wire


@admin.register(Project)
class ProjectAdmin(admin.ModelAdmin):
    list_display = ("id", "title", "owner", "public", "theme", "updated_at")
    list_filter = ("public", "theme", "background_pattern", "wire_style")
    search_fields = ("title", "description", "owner__username", "owner__email")
    readonly_fields = ("share_token", "collab_token", "updated_at")


@admin.register(Card)
class CardAdmin(admin.ModelAdmin):
    list_display = ("id", "project", "card_type", "text", "x", "y", "index")
    list_filter = ("card_type",)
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
