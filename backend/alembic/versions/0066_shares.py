"""Sharing to unlock free applications: each person's own link for each place

Revision ID: 0066
Revises: 0065
"""

import sqlalchemy as sa

from alembic import op

revision = "0066"
down_revision = "0065"
branch_labels = None
depends_on = None

TS = sa.DateTime(timezone=True)


def upgrade() -> None:
    op.add_column(
        "users", sa.Column("share_needed", sa.Boolean(), nullable=False, server_default=sa.false())
    )
    op.create_table(
        "share_links",
        sa.Column("token", sa.String(16), primary_key=True),
        sa.Column(
            "user_id", sa.Uuid(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False
        ),
        sa.Column("place", sa.String(10), nullable=False),
        sa.Column("seen_at", TS),
        sa.Column("seen_by", sa.String(8)),
        sa.Column("opens", sa.Integer(), nullable=False, server_default="0"),
        sa.UniqueConstraint("user_id", "place", name="uq_share_links_place"),
    )


def downgrade() -> None:
    op.drop_table("share_links")
    op.drop_column("users", "share_needed")
