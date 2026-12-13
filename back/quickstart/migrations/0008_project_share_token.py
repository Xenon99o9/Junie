import uuid
from django.db import migrations, models


def populate_share_tokens(apps, schema_editor):
    Project = apps.get_model("quickstart", "Project")
    for project in Project.objects.filter(share_token__isnull=True):
        project.share_token = uuid.uuid4()
        project.save(update_fields=["share_token"])


class Migration(migrations.Migration):

    dependencies = [
        ("quickstart", "0007_customization_fields"),
    ]

    operations = [
        migrations.AddField(
            model_name="project",
            name="share_token",
            field=models.UUIDField(default=uuid.uuid4, editable=False, null=True),
        ),
        migrations.RunPython(populate_share_tokens, migrations.RunPython.noop),
        migrations.AlterField(
            model_name="project",
            name="share_token",
            field=models.UUIDField(default=uuid.uuid4, editable=False, unique=True),
        ),
    ]
