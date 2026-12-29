"""Form memory, reading ahead, and jobs that wait for an answer instead of being skipped

Revision ID: 0067
Revises: 0066
"""

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision = "0067"
down_revision = "0066"
branch_labels = None
depends_on = None

TS = sa.DateTime(timezone=True)
JSONB = postgresql.JSONB

# only these properties of a field may be stored: an answer has nowhere to go (models/tables.py)
KEYS = (
    "key", "name", "label", "kind", "options", "required", "step", "section", "limits",
    "conditional",
)  # fmt: skip


def _structure_only(column: str) -> str:
    known = " && ".join(f'@.key != "{k}"' for k in KEYS)
    return (
        f"NOT jsonb_path_exists({column}, '$[*].keyvalue() ? ({known})')"
        f" AND NOT jsonb_path_exists({column},"
        ' \'$[*].limits.keyvalue() ? (@.key != "max" || @.value.type() != "number")\')'
    )


SKIPPED_FOR = "The form asks something your profile cannot answer: "

# Applications given up because of a question nobody was asked: they wait for the answer instead,
# with the questions named in the reason (reading the form again fills in the rest). Only jobs that
# are still open, in a search that is still running, that never went out.
REPAIR = """
UPDATE aa_applications a
SET status = 'needs_answer',
    skip_reason = NULL,
    not_before = NULL,
    needs_input = asked.items
FROM (
    SELECT s.id, jsonb_agg(
        jsonb_build_object(
            'kind', 'answer',
            'field', 'asked_' || q.n,
            'question', btrim(q.label),
            'reason', 'The form asks this and you have not answered it yet.',
            'unread', true
        ) ORDER BY q.n
    ) AS items
    FROM aa_applications s,
         regexp_split_to_table(substr(s.skip_reason, length(CAST(:skipped AS text)) + 1), '; ')
             WITH ORDINALITY AS q(label, n)
    WHERE s.status = 'skipped'
      AND starts_with(s.skip_reason, CAST(:skipped AS text))
      AND btrim(q.label) <> ''
      -- a reason cut at its longest may end in half a question
      AND (length(s.skip_reason) < 300 OR q.n = 1 OR q.n < (
          SELECT count(*) FROM regexp_split_to_table(s.skip_reason, '; ')))
    GROUP BY s.id
) AS asked,
aa_postings p, aa_campaigns c
WHERE asked.id = a.id
  AND p.id = a.posting_id
  AND (p.expires_at IS NULL OR p.expires_at > now())
  AND c.id = a.campaign_id AND c.status = 'active'
  AND NOT EXISTS (
      SELECT 1 FROM aa_attempts t
      WHERE t.application_id = a.id
        AND t.state IN ('claimed', 'dispatched', 'confirmed', 'ambiguous')
  )
"""

UNDO = """
UPDATE aa_applications a
SET status = 'skipped',
    skip_reason = left(CAST(:skipped AS text) || coalesce((
        SELECT string_agg(n->>'question', '; ') FROM jsonb_array_elements(a.needs_input) n
    ), ''), 300),
    needs_input = '[]'::jsonb
WHERE a.status = 'needs_answer'
"""


def _count(name: str) -> sa.Column:
    return sa.Column(name, sa.Integer(), nullable=False, server_default="0")


# Greenhouse jobs that list the employer's own page: the form is on Greenhouse's public address for
# that board and job
GREENHOUSE = r"""
UPDATE aa_postings p
SET application_url = 'https://boards.greenhouse.io/embed/job_app?for=' || s.board
        || '&token=' || substring(p.application_url from '[?&]gh_jid=([0-9]+)'),
    evidence = p.evidence || jsonb_build_object('employer_page', p.application_url)
FROM aa_posting_aliases a JOIN aa_job_sources s ON s.id = a.job_source_id
WHERE a.posting_id = p.id AND p.source = 'greenhouse' AND s.kind = 'greenhouse'
  AND s.board ~ '^[A-Za-z0-9_-]{1,80}$'
  AND p.application_url !~* '^https?://([^/]*[.])?greenhouse[.]io/'
  AND p.application_url ~ '[?&]gh_jid=[0-9]+'
  AND (p.expires_at IS NULL OR p.expires_at > now())
"""


def upgrade() -> None:
    empty = sa.text("'[]'::jsonb")
    op.create_table(
        "aa_form_templates",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("system", sa.String(20), nullable=False),
        sa.Column("host", sa.String(253), nullable=False),
        sa.Column("signature", sa.String(64), nullable=False),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column("fields", JSONB(), nullable=False),
        sa.Column("source", sa.String(8), nullable=False),
        sa.Column("status", sa.String(10), nullable=False),
        sa.Column("off", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("reason", sa.String(300), nullable=False, server_default=""),
        _count("seen"),
        _count("confirmed"),
        _count("refused"),
        _count("unknown"),
        _count("handed_over"),
        _count("human_check"),
        _count("refused_in_a_row"),
        sa.Column("seconds", JSONB(), nullable=False, server_default=empty),
        sa.Column("held_at", TS),
        sa.Column("created_at", TS, nullable=False),
        sa.Column("updated_at", TS, nullable=False),
        sa.UniqueConstraint("system", "host", "signature", name="uq_aa_form_templates_shape"),
        sa.CheckConstraint(_structure_only("fields"), name="ck_aa_form_templates_structure"),
    )
    op.create_table(
        "aa_posting_forms",
        sa.Column(
            "posting_id",
            sa.Uuid(),
            sa.ForeignKey("aa_postings.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column(
            "template_id", sa.Uuid(), sa.ForeignKey("aa_form_templates.id", ondelete="SET NULL")
        ),
        sa.Column("questions", JSONB(), nullable=False, server_default=empty),
        sa.Column("source", sa.String(8), nullable=False),
        sa.Column("blocked", sa.String(12)),
        sa.Column("host", sa.String(253), nullable=False, server_default=""),
        _count("tries"),
        sa.Column("read_at", TS),
        sa.Column("next_read_at", TS, nullable=False),
        sa.CheckConstraint(_structure_only("questions"), name="ck_aa_posting_forms_structure"),
    )
    op.create_index("ix_aa_posting_forms_template_id", "aa_posting_forms", ["template_id"])
    op.create_index("ix_aa_posting_forms_host_read", "aa_posting_forms", ["host", "read_at"])
    op.create_index("ix_aa_posting_forms_next_read", "aa_posting_forms", ["next_read_at"])
    op.get_bind().execute(sa.text(REPAIR), {"skipped": SKIPPED_FOR})
    op.get_bind().execute(sa.text(GREENHOUSE))


def downgrade() -> None:
    op.get_bind().execute(sa.text(UNDO), {"skipped": SKIPPED_FOR})
    op.drop_table("aa_posting_forms")
    op.drop_table("aa_form_templates")
