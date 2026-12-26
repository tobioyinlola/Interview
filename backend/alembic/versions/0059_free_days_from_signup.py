"""The free days count from sign-up, so only whether someone was told is kept

Revision ID: 0059
Revises: 0058
"""

import sqlalchemy as sa

from alembic import op

revision = "0059"
down_revision = "0058"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "users",
        sa.Column("free_end_told", sa.Boolean(), nullable=False, server_default=sa.false()),
    )
    op.drop_column("wallets", "free_end_told")
    op.drop_column("wallets", "free_from")


def downgrade() -> None:
    op.add_column("wallets", sa.Column("free_from", sa.Date(), nullable=True))
    op.add_column(
        "wallets",
        sa.Column("free_end_told", sa.Boolean(), nullable=False, server_default=sa.false()),
    )
    op.drop_column("users", "free_end_told")
