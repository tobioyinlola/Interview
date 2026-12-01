"""Fingerprints of the directory pages a model has read, so an unchanged page is not read again

Revision ID: 0047
Revises: 0046
"""

import sqlalchemy as sa

from alembic import op

revision = "0047"
down_revision = "0046"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "aa_directory_pages",
        sa.Column("directory", sa.String(120), primary_key=True),
        sa.Column("url", sa.String(500), primary_key=True),
        sa.Column("digest", sa.String(64), nullable=False),
        sa.Column("read_at", sa.DateTime(timezone=True), nullable=False),
    )


def downgrade() -> None:
    op.drop_table("aa_directory_pages")
