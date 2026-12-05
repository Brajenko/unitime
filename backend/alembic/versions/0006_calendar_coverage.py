"""Track confirmed availability per selected calendar."""

import sqlalchemy as sa
from alembic import op

revision = "0006_calendar_coverage"
down_revision = "0005_merge_sync_availability"
branch_labels = None
depends_on = None


def upgrade() -> None:
    for name in ("coverage_start", "coverage_end", "last_synced_at"):
        op.add_column("calendar_collections", sa.Column(name, sa.DateTime(timezone=True)))
    op.add_column("calendar_collections", sa.Column("sync_error", sa.String(32)))
    op.add_column("sync_jobs", sa.Column("tz", sa.String(64), nullable=False, server_default="Europe/Moscow"))


def downgrade() -> None:
    op.drop_column("sync_jobs", "tz")
    for name in ("sync_error", "last_synced_at", "coverage_end", "coverage_start"):
        op.drop_column("calendar_collections", name)
