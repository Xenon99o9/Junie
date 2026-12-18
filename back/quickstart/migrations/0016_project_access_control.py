from django.conf import settings
from django.db import migrations, models
import django.db.models.deletion


def migrate_collaborators_forward(apps, schema_editor):
    Project = apps.get_model('quickstart', 'Project')
    ProjectCollaborator = apps.get_model('quickstart', 'ProjectCollaborator')
    OldThrough = Project.collaborators.through
    db_alias = schema_editor.connection.alias

    existing_rows = list(OldThrough.objects.using(db_alias).all())
    if existing_rows:
        ProjectCollaborator.objects.using(db_alias).bulk_create(
            [
                ProjectCollaborator(
                    project_id=row.project_id,
                    user_id=row.user_id,
                    role='editor',
                )
                for row in existing_rows
            ],
            ignore_conflicts=True,
        )


def migrate_collaborators_reverse(apps, schema_editor):
    Project = apps.get_model('quickstart', 'Project')
    ProjectCollaborator = apps.get_model('quickstart', 'ProjectCollaborator')
    OldThrough = Project.collaborators.through
    db_alias = schema_editor.connection.alias

    memberships = list(ProjectCollaborator.objects.using(db_alias).all())
    if memberships:
        OldThrough.objects.using(db_alias).bulk_create(
            [
                OldThrough(
                    project_id=m.project_id,
                    user_id=m.user_id,
                )
                for m in memberships
            ],
            ignore_conflicts=True,
        )


class Migration(migrations.Migration):

    dependencies = [
        ('quickstart', '0015_add_performance_indexes'),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]

    operations = [
        migrations.AddField(
            model_name='project',
            name='share_enabled',
            field=models.BooleanField(default=True),
        ),
        migrations.AddField(
            model_name='project',
            name='collab_enabled',
            field=models.BooleanField(default=True),
        ),
        migrations.CreateModel(
            name='ProjectCollaborator',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('role', models.CharField(choices=[('viewer', 'Viewer'), ('editor', 'Editor')], default='editor', max_length=16)),
                ('created_at', models.DateTimeField(auto_now_add=True)),
                ('project', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name='collaborator_memberships', to='quickstart.project')),
                ('user', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name='project_memberships', to=settings.AUTH_USER_MODEL)),
            ],
            options={
                'unique_together': {('project', 'user')},
                'indexes': [
                    models.Index(fields=['project', 'role'], name='proj_collab_proj_role_idx'),
                ],
            },
        ),
        migrations.RunPython(
            migrate_collaborators_forward,
            migrate_collaborators_reverse,
        ),
        migrations.RemoveField(
            model_name='project',
            name='collaborators',
        ),
        migrations.AddField(
            model_name='project',
            name='collaborators',
            field=models.ManyToManyField(
                blank=True,
                related_name='collaborating_projects',
                through='quickstart.ProjectCollaborator',
                to=settings.AUTH_USER_MODEL,
            ),
        ),
    ]
