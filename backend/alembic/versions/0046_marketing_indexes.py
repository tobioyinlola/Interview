"""Indexes on the foreign keys of the marketing tables (looking up what a person has seen, and
what uses a segment, must not scan)

Revision ID: 0046
Revises: 0045
"""

from alembic import op

revision = "0046"
down_revision = "0045"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_index("ix_announcements_segment", "announcements", ["segment_id"])
    op.create_index("ix_announcement_receipts_user", "announcement_receipts", ["user_id"])


def downgrade() -> None:
    op.drop_index("ix_announcement_receipts_user", table_name="announcement_receipts")
    op.drop_index("ix_announcements_segment", table_name="announcements")
