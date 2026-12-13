import uuid
from django.db import migrations, models


def populate_collab_tokens(apps, schema_editor):
    Project = apps.get_model("quickstart", "Project")
    for project in Project.objects.filter(collab_token__isnull=True):
        project.collab_token = uuid.uuid4()
        project.save(update_fields=["collab_token"])


class Migration(migrations.Migration):

    dependencies = [
        ("quickstart", "0009_friendship"),
    ]

    operations = [
        migrations.AddField(
            model_name="project",
            name="collab_token",
            field=models.UUIDField(default=uuid.uuid4, editable=False, null=True),
        ),
        migrations.RunPython(populate_collab_tokens, migrations.RunPython.noop),
        migrations.AlterField(
            model_name="project",
            name="collab_token",
            field=models.UUIDField(default=uuid.uuid4, editable=False, unique=True),
        ),
    ]
