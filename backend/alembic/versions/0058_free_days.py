"""The free applications last a set number of days, from the first one

Revision ID: 0058
Revises: 0057
"""

import sqlalchemy as sa

from alembic import op

revision = "0058"
down_revision = "0057"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # Empty for everyone already here: their free days start with their next application.
    op.add_column("wallets", sa.Column("free_from", sa.Date(), nullable=True))
    op.add_column(
        "wallets",
        sa.Column("free_end_told", sa.Boolean(), nullable=False, server_default=sa.false()),
    )


def downgrade() -> None:
    op.drop_column("wallets", "free_end_told")
    op.drop_column("wallets", "free_from")
