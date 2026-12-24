"""The wallet holds days, not money, and payments say which currency they were in

Revision ID: 0055
Revises: 0054
"""

import sqlalchemy as sa

from alembic import op

revision = "0055"
down_revision = "0054"
branch_labels = None
depends_on = None


def upgrade() -> None:
    for table in ("payments", "wallet_entries"):
        op.add_column(
            table, sa.Column("currency", sa.String(3), nullable=False, server_default="NGN")
        )
    # money already in a wallet becomes the days it would have paid for
    # (71428 kobo: what one day cost while wallets held naira)
    op.execute("UPDATE wallets SET free_days = free_days + balance_kobo / 71428")
    op.execute("UPDATE wallet_entries SET days = amount_kobo / 71428 WHERE kind = 'topup'")
    op.execute("UPDATE wallet_entries SET days = -1, amount_kobo = 0 WHERE kind = 'day'")
    op.drop_column("wallets", "balance_kobo")


def downgrade() -> None:
    op.add_column(
        "wallets", sa.Column("balance_kobo", sa.BigInteger, nullable=False, server_default="0")
    )
    for table in ("payments", "wallet_entries"):
        op.drop_column(table, "currency")
