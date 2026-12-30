"""A check on the employer's page can be passed by its owner from their own screen.

Revision ID: 0073
Revises: 0072
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "0073"
down_revision = "0072"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("aa_live_views", sa.Column("application_id", postgresql.UUID(as_uuid=True)))
    op.add_column("aa_live_views", sa.Column("check_until", sa.DateTime(timezone=True)))
    op.add_column("aa_live_views", sa.Column("taps", postgresql.JSONB))


def downgrade() -> None:
    for name in ("taps", "check_until", "application_id"):
        op.drop_column("aa_live_views", name)
