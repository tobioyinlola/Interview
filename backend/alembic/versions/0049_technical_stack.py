"""A technical session can name the stack it is for and the level it is pitched at

Revision ID: 0049
Revises: 0048
"""

import sqlalchemy as sa

from alembic import op

revision = "0049"
down_revision = "0048"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "sessions", sa.Column("tech_stack", sa.String(200), nullable=False, server_default="")
    )
    op.add_column(
        "sessions", sa.Column("tech_level", sa.String(10), nullable=False, server_default="")
    )


def downgrade() -> None:
    op.drop_column("sessions", "tech_level")
    op.drop_column("sessions", "tech_stack")
