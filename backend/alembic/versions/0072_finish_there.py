"""Applications our servers left at a person's check may be finished on their own computer.

Revision ID: 0072
Revises: 0071
"""

from alembic import op

revision = "0072"
down_revision = "0071"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(
        """
        UPDATE aa_applications a SET match = coalesce(a.match, '{}'::jsonb) || '{"check": true}'
        WHERE a.status = 'apply_yourself' AND a.id IN (
            SELECT x.application_id FROM (
                SELECT DISTINCT ON (t.application_id) t.application_id, t.failure_message,
                       t.dispatched_at, t.claimed_at
                FROM aa_attempts t ORDER BY t.application_id, t.claimed_at DESC
            ) x
            WHERE x.dispatched_at IS NOT NULL AND x.failure_message ILIKE '%human check%'
              AND x.claimed_at > now() - interval '45 days'
        )
        """
    )


def downgrade() -> None:
    op.execute("UPDATE aa_applications SET match = match - 'check' WHERE match ? 'check'")
