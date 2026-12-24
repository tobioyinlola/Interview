"""Auto-Apply: jobs the candidate bookmarked

Revision ID: 0053
Revises: 0052
"""

import sqlalchemy as sa

from alembic import op

revision = "0053"
down_revision = "0052"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "aa_applications",
        sa.Column("saved", sa.Boolean, nullable=False, server_default=sa.text("false")),
    )


def downgrade() -> None:
    op.drop_column("aa_applications", "saved")
