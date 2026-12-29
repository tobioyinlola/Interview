"""What the employer says beside a question is kept with the form: its note, and how many choices
may be picked. Forms that somebody's questions come from are read again for it.

Revision ID: 0068
Revises: 0067
"""

from alembic import op

revision = "0068"
down_revision = "0067"
branch_labels = None
depends_on = None

OLD = (
    "key", "name", "label", "kind", "options", "required", "step", "section", "limits",
    "conditional",
)  # fmt: skip
KEYS = (*OLD, "help", "many", "pick_min", "pick_max")
TABLES = (("aa_form_templates", "fields"), ("aa_posting_forms", "questions"))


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
    op.execute(
        "UPDATE aa_posting_forms f SET next_read_at = now() FROM aa_applications a"
        " WHERE a.posting_id = f.posting_id AND a.status IN ('needs_answer', 'needs_input')"
        " AND f.blocked IS NULL"
    )


def downgrade() -> None:
    for table, column in TABLES:
        op.execute(
            f"UPDATE {table} SET {column} = coalesce((SELECT jsonb_agg("  # noqa: S608
            "x.f - 'help' - 'many' - 'pick_min' - 'pick_max' ORDER BY x.n)"
            f" FROM jsonb_array_elements({column}) WITH ORDINALITY AS x(f, n)), '[]'::jsonb)"
        )
    _rule(OLD)
