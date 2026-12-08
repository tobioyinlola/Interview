"""A session can be a technical interview, with the language its code answers are written in

Revision ID: 0048
Revises: 0047
"""

import sqlalchemy as sa

from alembic import op

revision = "0048"
down_revision = "0047"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "sessions", sa.Column("kind", sa.String(10), nullable=False, server_default="general")
    )
    op.add_column(
        "sessions",
        sa.Column("code_language", sa.String(20), nullable=False, server_default="python"),
    )


def downgrade() -> None:
    op.drop_column("sessions", "code_language")
    op.drop_column("sessions", "kind")
