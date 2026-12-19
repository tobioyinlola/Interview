"""The daily digest: what was sent, what was skipped and why, in the last day."""

import uuid
from datetime import UTC, datetime, timedelta

from sqlalchemy.ext.asyncio import AsyncSession

from app.autoapply import digest
from app.models import Application, JobPosting, User

NOW = datetime(2026, 12, 19, 12, tzinfo=UTC)


async def test_the_digest_counts_sent_skipped_and_failed_with_reasons(db: AsyncSession) -> None:
    user = User(email=f"{uuid.uuid4()}@example.com")
    db.add(user)
    await db.flush()
    rows = [
        ("submitted", None, 1),
        ("sent_email", None, 2),
        ("skipped", "The form asks something your profile cannot answer: citizenship", 3),
        ("failed", "The site was down", 4),
        ("submitted", None, 40),  # older than a day: left out
    ]
    for i, (status, reason, hours_ago) in enumerate(rows):
        posting = JobPosting(
            canonical_key=f"digest-{uuid.uuid4()}",
            title=f"Role {i}",
            company=f"Co {i}",
            description="",
        )
        db.add(posting)
        await db.flush()
        db.add(
            Application(
                user_id=user.id,
                posting_id=posting.id,
                status=status,
                skip_reason=reason,
                updated_at=NOW - timedelta(hours=hours_ago),
            )
        )
    await db.commit()
    out = await digest.build(db, user.id, NOW)
    assert (out["sent"], out["skipped"], out["failed"]) == (2, 1, 1)
    assert "citizenship" in out["skipped_items"][0]["reason"]
