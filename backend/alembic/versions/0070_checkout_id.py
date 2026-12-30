"""The payment company's own number for each payment, to look it up by.

Revision ID: 0070
Revises: 0069
"""

import sqlalchemy as sa

from alembic import op

revision = "0070"
down_revision = "0069"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("payments", sa.Column("checkout_id", sa.String(64), nullable=True))
    op.create_index("ix_payments_checkout_id", "payments", ["checkout_id"])


def downgrade() -> None:
    op.drop_index("ix_payments_checkout_id", "payments")
    op.drop_column("payments", "checkout_id")
