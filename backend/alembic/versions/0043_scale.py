"""Scaling: indexes for fair scheduling and the checks that keep outreach polite across everyone;
the employer site each form attempt went to (a per-site rate across the platform)

Additive: one nullable column and indexes.

Revision ID: 0043
Revises: 0042
"""

import sqlalchemy as sa
from alembic import op

revision = "0043"
down_revision = "0042"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("aa_attempts", sa.Column("host", sa.String(253), nullable=True))
    op.create_index("ix_aa_attempts_host_claimed", "aa_attempts", ["host", "claimed_at"])
    op.create_index(
        "ix_bg_tasks_kind_user_finished", "bg_tasks", ["kind", "user_id", "finished_at"]
    )
    op.create_index("ix_aa_hunt_targets_contact_sent", "aa_hunt_targets", ["contact_id", "sent_at"])
    op.create_index("ix_aa_hunt_targets_startup_sent", "aa_hunt_targets", ["startup_id", "sent_at"])
    op.create_index(
        "ix_aa_outreach_recipient_sent",
        "aa_outreach",
        [sa.text("lower(recipient)"), "sent_at"],
    )


def downgrade() -> None:
    op.drop_index("ix_aa_outreach_recipient_sent", table_name="aa_outreach")
    op.drop_index("ix_aa_hunt_targets_startup_sent", table_name="aa_hunt_targets")
    op.drop_index("ix_aa_hunt_targets_contact_sent", table_name="aa_hunt_targets")
    op.drop_index("ix_bg_tasks_kind_user_finished", table_name="bg_tasks")
    op.drop_index("ix_aa_attempts_host_claimed", table_name="aa_attempts")
    op.drop_column("aa_attempts", "host")
