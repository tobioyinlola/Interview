"""Auto-Apply plans: wallet, its history, payments, and noticing one person with several accounts

Revision ID: 0052
Revises: 0051
"""

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision = "0052"
down_revision = "0051"
branch_labels = None
depends_on = None

UUID = postgresql.UUID(as_uuid=True)
TS = sa.DateTime(timezone=True)


def _user(**kw: object) -> sa.Column:
    return sa.Column("user_id", UUID, sa.ForeignKey("users.id", ondelete="CASCADE"), **kw)


def upgrade() -> None:
    op.create_table(
        "person_keys",
        _user(primary_key=True),
        sa.Column("kind", sa.String(10), primary_key=True),
        sa.Column("key_hash", sa.String(64), nullable=False),
    )
    op.create_index("ix_person_keys_key_hash", "person_keys", ["key_hash"])
    op.create_table(
        "wallets",
        _user(primary_key=True),
        sa.Column("balance_kobo", sa.BigInteger, nullable=False),
        sa.Column("free_days", sa.Integer, nullable=False),
        sa.Column("paid_day", sa.Date, nullable=True),
        sa.Column("start_free", sa.Boolean, nullable=False),
        sa.Column("reminded", sa.Integer, nullable=False),
        sa.Column("updated_at", TS, nullable=False),
    )
    op.create_table(
        "wallet_entries",
        sa.Column("id", UUID, primary_key=True),
        _user(nullable=False),
        sa.Column("kind", sa.String(10), nullable=False),
        sa.Column("amount_kobo", sa.BigInteger, nullable=False),
        sa.Column("days", sa.Integer, nullable=False),
        sa.Column("reference", sa.String(100), nullable=False, unique=True),
        sa.Column("created_at", TS, nullable=False),
    )
    op.create_index("ix_wallet_entries_user_id", "wallet_entries", ["user_id"])
    op.create_table(
        "payments",
        sa.Column("id", UUID, primary_key=True),
        _user(nullable=False),
        sa.Column("reference", sa.String(64), nullable=False, unique=True),
        sa.Column("days", sa.Integer, nullable=False),
        sa.Column("amount_kobo", sa.BigInteger, nullable=False),
        sa.Column("status", sa.String(10), nullable=False),
        sa.Column("created_at", TS, nullable=False),
        sa.Column("paid_at", TS, nullable=True),
    )
    op.create_index("ix_payments_user_id", "payments", ["user_id"])
    op.create_index("ix_payments_status", "payments", ["status"])
    op.create_index("ix_user_devices_cookie_hash", "user_devices", ["cookie_hash"])


def downgrade() -> None:
    op.drop_index("ix_user_devices_cookie_hash", table_name="user_devices")
    for table in ("payments", "wallet_entries", "wallets", "person_keys"):
        op.drop_table(table)
