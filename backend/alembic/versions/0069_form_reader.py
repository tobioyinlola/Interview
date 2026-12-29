"""Which reader read a form. One read by an older reader is read again for those who wait: a worker
that is on its way out may read it once more after the update.

Revision ID: 0069
Revises: 0068
"""

import sqlalchemy as sa

from alembic import op

revision = "0069"
down_revision = "0068"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "aa_posting_forms",
        sa.Column("reader", sa.SmallInteger(), nullable=False, server_default="0"),
    )


def downgrade() -> None:
    op.drop_column("aa_posting_forms", "reader")
