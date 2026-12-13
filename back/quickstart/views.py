from django.contrib.auth.models import Group, User
from rest_framework import generics, parsers, permissions, status, viewsets
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework_simplejwt.views import TokenObtainPairView

from .models import Card, Project, Wire
from .serializers import (
    CardSerializer,
    ChangePasswordSerializer,
    EmailOrUsernameTokenObtainPairSerializer,
    GroupSerializer,
    ProfileSerializer,
    ProjectSerializer,
    RegisterSerializer,
    SoftUserSerializer,
    UserSerializer,
    WireSerializer,
)


class UserViewSet(viewsets.ModelViewSet):
    """
    API endpoint that allows users to be viewed or edited.
    """

    queryset = User.objects.all().order_by("-date_joined")
    serializer_class = UserSerializer
    permission_classes = [permissions.IsAuthenticated]


class GroupViewSet(viewsets.ModelViewSet):
    """
    API endpoint that allows groups to be viewed or edited.
    """

    queryset = Group.objects.all().order_by("name")
    serializer_class = GroupSerializer
    permission_classes = [permissions.IsAuthenticated]
    


class ProjectViewSet(viewsets.ModelViewSet):
    queryset = Project.objects.all()
    serializer_class = ProjectSerializer
    permission_classes = [permissions.IsAuthenticated]
    pagination_class = None

    def get_queryset(self):
        return Project.objects.filter(owner=self.request.user).order_by("-updated_at", "-id")

    def perform_create(self, serializer):
        serializer.save(owner=self.request.user)


class ProjectScopedMixin:
    permission_classes = [permissions.IsAuthenticated]
    pagination_class = None

    def get_queryset(self):
        qs = super().get_queryset().filter(project__owner=self.request.user)
        project_id = self.request.query_params.get("project")
        if project_id is not None:
            qs = qs.filter(project_id=project_id)
        return qs


class CardViewSet(ProjectScopedMixin, viewsets.ModelViewSet):
    queryset = Card.objects.all()
    serializer_class = CardSerializer
    parser_classes = [parsers.MultiPartParser, parsers.FormParser, parsers.JSONParser]


class WireViewSet(ProjectScopedMixin, viewsets.ModelViewSet):
    queryset = Wire.objects.all()
    serializer_class = WireSerializer

class RegisterView(generics.CreateAPIView):
    queryset = User.objects.all()
    serializer_class = RegisterSerializer
    permission_classes = [permissions.AllowAny]
    authentication_classes = []


class LoginView(TokenObtainPairView):
    serializer_class = EmailOrUsernameTokenObtainPairSerializer
    permission_classes = [permissions.AllowAny]
    authentication_classes = []


class MeView(generics.RetrieveUpdateDestroyAPIView):
    serializer_class = ProfileSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_object(self):
        return self.request.user


class ChangePasswordView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request):
        serializer = ChangePasswordSerializer(data=request.data, context={"request": request})
        serializer.is_valid(raise_exception=True)
        request.user.set_password(serializer.validated_data["new_password"])
        request.user.save()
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
        qs = User.objects.all().order_by("username")
        if query:
            qs = qs.filter(username__icontains=query)
        return qs[:20]