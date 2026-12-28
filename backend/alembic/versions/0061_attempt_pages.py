"""The employer's page after an application was sent, as proof

Revision ID: 0061
Revises: 0060
"""

import sqlalchemy as sa

from alembic import op

revision = "0061"
down_revision = "0060"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "aa_attempt_pages",
        sa.Column(
            "attempt_id",
            sa.Uuid(),
            sa.ForeignKey("aa_attempts.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column("url", sa.String(500), nullable=False, server_default=""),
        sa.Column("text", sa.Text(), nullable=False, server_default=""),
        sa.Column("image", sa.LargeBinary()),
        sa.Column("taken_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_aa_attempt_pages_taken_at", "aa_attempt_pages", ["taken_at"])


def downgrade() -> None:
    op.drop_table("aa_attempt_pages")
