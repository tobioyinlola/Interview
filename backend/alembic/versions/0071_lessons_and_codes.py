"""What the form filler learns from its own failures, and the codes employers email during an
application. A stored form also says which of its boxes take only a date.

Revision ID: 0071
Revises: 0070
"""

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision = "0071"
down_revision = "0070"
branch_labels = None
depends_on = None

OLD = (
    "key", "name", "label", "kind", "options", "required", "step", "section", "limits",
    "conditional", "help", "many", "pick_min", "pick_max",
)  # fmt: skip
KEYS = (*OLD, "date")
TABLES = (("aa_form_templates", "fields"), ("aa_posting_forms", "questions"))
TS = sa.DateTime(timezone=True)


def _structure_only(column: str, keys: tuple[str, ...]) -> str:
    known = " && ".join(f'@.key != "{k}"' for k in keys)
    return (
        f"NOT jsonb_path_exists({column}, '$[*].keyvalue() ? ({known})')"
        f" AND NOT jsonb_path_exists({column},"
        ' \'$[*].limits.keyvalue() ? (@.key != "max" || @.value.type() != "number")\')'
    )


def _rule(keys: tuple[str, ...]) -> None:
    for table, column in TABLES:
        op.drop_constraint(f"ck_{table}_structure", table, type_="check")
        op.create_check_constraint(f"ck_{table}_structure", table, _structure_only(column, keys))


def upgrade() -> None:
    _rule(KEYS)
    op.create_table(
        "aa_form_ways",
        sa.Column("system", sa.String(20), primary_key=True),
        sa.Column("control", sa.String(20), primary_key=True),
        sa.Column("way", sa.String(10), primary_key=True),
        sa.Column("worked", sa.Integer, nullable=False, server_default="0"),
        sa.Column("failed", sa.Integer, nullable=False, server_default="0"),
        sa.Column("in_a_row", sa.Integer, nullable=False, server_default="0"),
        sa.Column("updated_at", TS, nullable=False),
    )
    op.create_table(
        "aa_form_lessons",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("system", sa.String(20), nullable=False),
        sa.Column("cause", sa.String(160), nullable=False),
        sa.Column("sample", sa.String(300), nullable=False, server_default=""),
        sa.Column("times", sa.Integer, nullable=False, server_default="0"),
        sa.Column("engine", sa.String(16), nullable=False, server_default=""),
        sa.Column("tries", sa.Integer, nullable=False, server_default="0"),
        sa.Column("released", sa.Integer, nullable=False, server_default="0"),
        sa.Column("first_at", TS, nullable=False),
        sa.Column("last_at", TS, nullable=False),
        sa.Column("try_at", TS, nullable=True),
        sa.Column("solved_at", TS, nullable=True),
        sa.UniqueConstraint("system", "cause", name="uq_aa_form_lessons_cause"),
    )
    op.create_table(
        "aa_codes",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "user_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
            index=True,
        ),
        sa.Column(
            "application_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("aa_applications.id", ondelete="CASCADE"),
            nullable=False,
            index=True,
        ),
        sa.Column("asked_at", TS, nullable=False),
        sa.Column("until", TS, nullable=False),
        sa.Column("length", sa.SmallInteger, nullable=True),
        sa.Column("person", sa.Boolean, nullable=False, server_default=sa.false()),
        sa.Column("words", sa.String(300), nullable=False, server_default=""),
        sa.Column("code", sa.Text, nullable=True),
        sa.Column("state", sa.String(8), nullable=False, server_default="waiting"),
    )


def downgrade() -> None:
    op.drop_table("aa_codes")
    op.drop_table("aa_form_lessons")
    op.drop_table("aa_form_ways")
    for table, column in TABLES:
        op.execute(
            f"UPDATE {table} SET {column} = coalesce((SELECT jsonb_agg("  # noqa: S608
            "x.f - 'date' ORDER BY x.n)"
            f" FROM jsonb_array_elements({column}) WITH ORDINALITY AS x(f, n)), '[]'::jsonb)"
        )
    _rule(OLD)
