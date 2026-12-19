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


def test_proof_levels() -> None:
    from app.autoapply import delivery
    from app.models import SubmissionAttempt

    app = Application(status="submitted")
    form = SubmissionAttempt(
        channel="form",
        state="confirmed",
        provider_ref="R-1",
        receipt={"evidence": "Thank you, your application was received", "executor": "cloud"},
        finished_at=NOW,
    )
    p = delivery.proof(app, [form])
    assert p and p["level"] == "employer_page" and p["reference"] == "R-1"
    mail = SubmissionAttempt(channel="email", state="confirmed", provider_ref="<m@x>")
    assert delivery.proof(Application(status="sent_email"), [mail])["level"] == "your_mailbox"  # type: ignore[index]
    # a click with nothing showing it arrived is not proof; neither is an unfinished application
    assert delivery.proof(Application(status="confirmation_pending"), [form]) is None
    assert delivery.proof(app, []) is None
