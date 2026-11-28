"""Africa becomes a region startup outreach can write to: startups already found whose country is
in Africa (they were filed as 'other') move into it

Data only: no schema change.

Revision ID: 0044
Revises: 0043
"""

import sqlalchemy as sa
from alembic import op

revision = "0044"
down_revision = "0043"
branch_labels = None
depends_on = None

AFRICA = (
    "nigeria", "kenya", "ghana", "south africa", "egypt", "rwanda", "uganda", "tanzania",
    "ethiopia", "senegal", "ivory coast", "cote d'ivoire", "côte d'ivoire", "morocco", "tunisia",
    "cameroon", "zambia", "zimbabwe", "botswana", "namibia", "malawi", "mozambique", "benin",
    "togo", "burkina faso", "mali", "sierra leone", "liberia", "gambia", "mauritius",
    "madagascar", "angola", "algeria", "democratic republic of the congo", "drc", "congo",
    "somalia", "sudan", "niger", "lesotho", "eswatini", "seychelles", "cape verde", "africa",
)  # fmt: skip


def upgrade() -> None:
    op.get_bind().execute(
        sa.text(
            "UPDATE aa_startups SET region = 'africa' "
            "WHERE region = 'other' AND lower(trim(country)) = ANY(:names)"
        ),
        {"names": list(AFRICA)},
    )


def downgrade() -> None:
    op.get_bind().execute(
        sa.text("UPDATE aa_startups SET region = 'other' WHERE region = 'africa'")
    )
