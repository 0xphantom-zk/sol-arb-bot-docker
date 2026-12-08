from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("pools", "0002_alter_liquiditypool_fee_bps"),
    ]

    operations = [
        migrations.AddField(
            model_name="liquiditypool",
            name="raw_json",
            field=models.JSONField(default=dict),
        ),
    ]
