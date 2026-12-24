"""The wallet holds credits: one for each application beyond the day's free ones

Revision ID: 0056
Revises: 0055
"""

import sqlalchemy as sa

from alembic import op

revision = "0056"
down_revision = "0055"
branch_labels = None
depends_on = None

# 7 days and 50 credits are both 5,000 naira, so days become credits at that price, rounded up.


def upgrade() -> None:
    op.add_column("wallets", sa.Column("credits", sa.Integer, nullable=False, server_default="0"))
    op.execute(
        "UPDATE wallets SET credits ="
        " ceil((free_days + CASE WHEN start_free THEN 1 ELSE 0 END) * 50 / 7.0)::int"
    )
    op.execute(
        "UPDATE wallets SET reminded ="
        " CASE WHEN credits > 10 THEN 9999 WHEN credits > 0 THEN 10 ELSE 0 END"
    )
    op.create_check_constraint("ck_wallets_credits", "wallets", "credits >= 0")
    for column in ("free_days", "paid_day", "start_free"):
        op.drop_column("wallets", column)

    # The history starts again from what each wallet held, so its lines add up to the balance.
    # What was paid and which invite rewards were claimed stay on record, at no credits.
    op.add_column(
        "wallet_entries", sa.Column("credits", sa.Integer, nullable=False, server_default="0")
    )
    op.execute("DELETE FROM wallet_entries WHERE kind IN ('day', 'start')")
    op.execute(
        "INSERT INTO wallet_entries (id, user_id, kind, amount_kobo, currency, days, credits,"
        " reference, created_at)"
        " SELECT gen_random_uuid(), user_id, 'moved', 0, 'NGN', 0, credits,"
        " 'moved:' || user_id, now() FROM wallets WHERE credits > 0"
    )
    op.drop_column("wallet_entries", "days")

    op.add_column("payments", sa.Column("credits", sa.Integer, nullable=False, server_default="0"))
    op.execute("UPDATE payments SET credits = ceil(days * 50 / 7.0)::int")
    op.alter_column("payments", "credits", server_default=None)
    op.drop_column("payments", "days")

    op.add_column(
        "aa_attempts",
        sa.Column("credit", sa.Boolean, nullable=False, server_default=sa.false()),
    )


def downgrade() -> None:
    op.execute("DELETE FROM wallet_entries WHERE kind IN ('used', 'back', 'moved')")
    op.drop_column("aa_attempts", "credit")
    for table in ("payments", "wallet_entries"):
        op.add_column(table, sa.Column("days", sa.Integer, nullable=False, server_default="0"))
        op.execute(
            sa.table(table, sa.column("days"), sa.column("credits"))
            .update()
            .values(days=sa.func.ceil(sa.column("credits") * 7 / 50.0))
        )
        op.drop_column(table, "credits")
    op.drop_constraint("ck_wallets_credits", "wallets")
    op.add_column("wallets", sa.Column("free_days", sa.Integer, nullable=False, server_default="0"))
    op.add_column("wallets", sa.Column("paid_day", sa.Date, nullable=True))
    op.add_column(
        "wallets", sa.Column("start_free", sa.Boolean, nullable=False, server_default=sa.false())
    )
    op.execute("UPDATE wallets SET free_days = ceil(credits * 7 / 50.0)::int")
    op.drop_column("wallets", "credits")
