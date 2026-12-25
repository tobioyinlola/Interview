"""Anyone can write to the team from the website, without an account

Revision ID: 0057
Revises: 0056
"""

import sqlalchemy as sa

from alembic import op

revision = "0057"
down_revision = "0056"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("support_tickets", sa.Column("guest_name", sa.String(120), nullable=True))
    op.add_column("support_tickets", sa.Column("guest_email", sa.String(320), nullable=True))
    op.alter_column("support_tickets", "user_id", nullable=True)
    op.create_check_constraint(
        "ck_support_tickets_sender",
        "support_tickets",
        "(user_id IS NULL) <> (guest_email IS NULL)",
    )
    op.create_index("ix_support_tickets_guest", "support_tickets", ["guest_email", "created_at"])


def downgrade() -> None:
    op.execute("DELETE FROM support_tickets WHERE user_id IS NULL")
    op.drop_index("ix_support_tickets_guest", "support_tickets")
    op.drop_constraint("ck_support_tickets_sender", "support_tickets")
    op.alter_column("support_tickets", "user_id", nullable=False)
    op.drop_column("support_tickets", "guest_email")
    op.drop_column("support_tickets", "guest_name")
