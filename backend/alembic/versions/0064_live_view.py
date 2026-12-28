"""The page an application is being filled in on, while its owner watches

Revision ID: 0064
Revises: 0063
"""

import sqlalchemy as sa

from alembic import op

revision = "0064"
down_revision = "0063"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "aa_live_views",
        sa.Column(
            "user_id",
            sa.Uuid(),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column("watching_until", sa.DateTime(timezone=True), nullable=False),
        sa.Column("image", sa.LargeBinary()),
        sa.Column("at", sa.DateTime(timezone=True)),
    )


def downgrade() -> None:
    op.drop_table("aa_live_views")
