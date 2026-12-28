"""Marketing emails: campaigns, who each went to, and who does not want them

Revision ID: 0065
Revises: 0064
"""

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision = "0065"
down_revision = "0064"
branch_labels = None
depends_on = None

TS = sa.DateTime(timezone=True)


def upgrade() -> None:
    op.add_column(
        "users",
        sa.Column("marketing_ok", sa.Boolean(), nullable=False, server_default=sa.false()),
    )
    op.create_table(
        "email_campaigns",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("name", sa.String(80), nullable=False),
        sa.Column("stage", sa.String(20)),
        sa.Column("after_days", sa.Integer()),
        sa.Column("segment_id", sa.Uuid(), sa.ForeignKey("segments.id", ondelete="SET NULL")),
        sa.Column("segment_lost", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("subject", sa.String(150), nullable=False),
        sa.Column("preheader", sa.String(150), nullable=False, server_default=""),
        sa.Column("heading", sa.String(120), nullable=False),
        sa.Column("body", sa.Text(), nullable=False),
        sa.Column("cta_label", sa.String(40)),
        sa.Column("cta_url", sa.String(300)),
        sa.Column("status", sa.String(10), nullable=False, server_default="draft"),
        sa.Column("send_at", TS),
        sa.Column("started_at", TS),
        sa.Column("finished_at", TS),
        sa.Column("created_at", TS, nullable=False, server_default=sa.func.now()),
        sa.Column("updated_at", TS, nullable=False, server_default=sa.func.now()),
    )
    op.create_index("ix_email_campaigns_segment", "email_campaigns", ["segment_id"])
    op.create_table(
        "email_campaign_sends",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "campaign_id",
            sa.Uuid(),
            sa.ForeignKey("email_campaigns.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "user_id", sa.Uuid(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False
        ),
        sa.Column("status", sa.String(8), nullable=False),
        sa.Column("sent_at", TS, nullable=False),
        sa.Column("clicked_at", TS),
        sa.Column("unsubscribed_at", TS),
        sa.UniqueConstraint("campaign_id", "user_id", name="uq_email_campaign_sends_person"),
    )
    op.create_index("ix_email_campaign_sends_user", "email_campaign_sends", ["user_id", "sent_at"])
    op.create_index("ix_email_campaign_sends_sent_at", "email_campaign_sends", ["sent_at"])


def downgrade() -> None:
    op.drop_table("email_campaign_sends")
    op.drop_table("email_campaigns")
    op.drop_column("users", "marketing_ok")
