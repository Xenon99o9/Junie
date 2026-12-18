"""
URL configuration for back project.

The `urlpatterns` list routes URLs to views. For more information please see:
    https://docs.djangoproject.com/en/6.1/topics/http/urls/
Examples:
Function views
    1. Add an import:  from my_app import views
    2. Add a URL to urlpatterns:  path('', views.home, name='home')
Class-based views
    1. Add an import:  from other_app.views import Home
    2. Add a URL to urlpatterns:  path('', Home.as_view(), name='home')
Including another URLconf
    1. Import the include() function: from django.urls import include, path
    2. Add a URL to urlpatterns:  path('blog/', include('blog.urls'))
"""

from django.conf import settings
from django.conf.urls.static import static
from django.contrib import admin
from django.urls import include, path
from rest_framework import routers
from rest_framework_simplejwt.views import TokenRefreshView, TokenVerifyView

from quickstart import views

router = routers.DefaultRouter()
router.register(r"users", views.UserViewSet)
router.register(r"groups", views.GroupViewSet)

router.register(r'projects', views.ProjectViewSet)
router.register(r'cards', views.CardViewSet)
router.register(r'wires', views.WireViewSet)

urlpatterns = [
    path("api/health/", views.HealthCheckView.as_view(), name="health_check"),
    path("api/users/search/", views.UserSearchView.as_view(), name="user_search"),
    path(
        "api/users/<int:user_id>/projects/",
        views.UserPublicProjectsView.as_view(),
        name="user_public_projects",
    ),
    path(
        "api/projects/public/",
        views.PublicProjectsListView.as_view(),
        name="public_projects",
    ),
    path(
        "api/projects/<int:project_id>/copy/",
        views.CopyPublicProjectView.as_view(),
        name="copy_public_project",
    ),
    path(
        "api/projects/<int:project_id>/snapshots/",
        views.ProjectSnapshotListCreateView.as_view(),
        name="project_snapshots",
    ),
    path(
        "api/projects/<int:project_id>/snapshots/<int:snap_id>/restore/",
        views.ProjectSnapshotRestoreView.as_view(),
        name="project_snapshot_restore",
    ),
    path(
        "api/cards/<int:card_id>/comments/",
        views.CardCommentListCreateView.as_view(),
        name="card_comments",
    ),
    path(
        "api/cards/<int:card_id>/comments/<int:comment_id>/",
        views.CardCommentDeleteView.as_view(),
        name="card_comment_delete",
    ),
    path(
        "api/cards/<int:card_id>/comments/<int:comment_id>/resolve/",
        views.CardCommentResolveView.as_view(),
        name="card_comment_resolve",
    ),
    path(
        "api/cards/<int:card_id>/reactions/",
        views.CardReactionToggleView.as_view(),
        name="card_reactions",
    ),
    path("api/friends/", views.FriendListView.as_view(), name="friend_list"),
    path("api/friends/request/", views.FriendRequestCreateView.as_view(), name="friend_request"),
    path(
        "api/friends/<int:pk>/accept/",
        views.FriendRequestAcceptView.as_view(),
        name="friend_accept",
    ),
    path(
        "api/friends/<int:pk>/",
        views.FriendshipDeleteView.as_view(),
        name="friend_delete",
    ),
    path("api/", include(router.urls)),
    path('api/register/', views.RegisterView.as_view(), name='register'),
    path('api/login/', views.LoginView.as_view(), name='login'),
    path('api/logout/', views.LogoutView.as_view(), name='logout'),
    path('api/oauth/providers/', views.OAuthProvidersView.as_view(), name='oauth_providers'),
    path('api/oauth/state/', views.OAuthStateView.as_view(), name='oauth_state'),
    path('api/oauth/google/', views.GoogleOAuthLoginView.as_view(), name='oauth_google'),
    path('api/oauth/github/', views.GitHubOAuthLoginView.as_view(), name='oauth_github'),
    path('api/me/', views.MeView.as_view(), name='me'),
    path('api/me/password/', views.ChangePasswordView.as_view(), name='change_password'),
    path('api/shared/<uuid:share_token>/', views.SharedProjectDetailView.as_view(), name='shared_project_detail'),
    path('api/shared/<uuid:share_token>/clone/', views.SharedProjectCloneView.as_view(), name='shared_project_clone'),
    path('api/collab/<uuid:collab_token>/', views.CollabProjectDetailView.as_view(), name='collab_project_detail'),
    path('api/token/refresh/', TokenRefreshView.as_view(), name='token_refresh'),
    path('api/token/verify/', TokenVerifyView.as_view(), name='token_verify'),
    path('admin/', admin.site.urls),
]

if settings.DEBUG:
    urlpatterns += static(settings.MEDIA_URL, document_root=settings.MEDIA_ROOT)