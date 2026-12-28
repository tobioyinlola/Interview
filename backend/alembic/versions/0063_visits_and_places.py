"""Where statistics come from, and plain totals of website visits

Revision ID: 0063
Revises: 0062
"""

import sqlalchemy as sa

from alembic import op

revision = "0063"
down_revision = "0062"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("client_events", sa.Column("country", sa.String(60)))
    op.add_column("client_events", sa.Column("city", sa.String(80)))
    op.create_index("ix_client_events_country_ts", "client_events", ["country", "ts"])
    op.create_table(
        "visit_counts",
        sa.Column("day", sa.Date(), primary_key=True),
        sa.Column("country", sa.String(60), primary_key=True),
        sa.Column("source", sa.String(20), primary_key=True),
        sa.Column("route", sa.String(80), primary_key=True),
        sa.Column("visits", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("views", sa.Integer(), nullable=False, server_default="0"),
    )


def downgrade() -> None:
    op.drop_table("visit_counts")
    op.drop_index("ix_client_events_country_ts", "client_events")
    op.drop_column("client_events", "city")
    op.drop_column("client_events", "country")
