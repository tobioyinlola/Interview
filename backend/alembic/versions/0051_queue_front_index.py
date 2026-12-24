"""Claiming work reads only the front of the queue, however long it is

Revision ID: 0051
Revises: 0050
"""

import sqlalchemy as sa

from alembic import op

revision = "0051"
down_revision = "0050"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_index(
        "ix_bg_tasks_waiting",
        "bg_tasks",
        ["resource", "priority", "run_at"],
        postgresql_where=sa.text("status = 'queued'"),
    )


def downgrade() -> None:
    op.drop_index("ix_bg_tasks_waiting", table_name="bg_tasks")
