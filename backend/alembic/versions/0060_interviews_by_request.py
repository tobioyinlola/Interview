"""Interviews are switched on per person, on request; each has a time limit; form answers are counted

Revision ID: 0060
Revises: 0059
"""

import sqlalchemy as sa

from alembic import op

revision = "0060"
down_revision = "0059"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "users",
        sa.Column("interview_access", sa.String(12), nullable=False, server_default="none"),
    )
    op.add_column("users", sa.Column("interview_requested_at", sa.DateTime(timezone=True)))
    # whoever already had an interview, or was given one by the team, keeps their access
    op.execute(
        "UPDATE users SET interview_access = 'active' WHERE id IN (SELECT user_id FROM sessions)"
        " OR id IN (SELECT user_id FROM session_credits WHERE kind <> 'trial')"
    )
    op.add_column(
        "sessions",
        sa.Column("listened_seconds", sa.Integer(), nullable=False, server_default="0"),
    )
    op.add_column(
        "usage", sa.Column("answer_calls", sa.Integer(), nullable=False, server_default="0")
    )


def downgrade() -> None:
    op.drop_column("usage", "answer_calls")
    op.drop_column("sessions", "listened_seconds")
    op.drop_column("users", "interview_requested_at")
    op.drop_column("users", "interview_access")
