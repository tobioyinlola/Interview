"""The daily digest: what Auto-Apply did for one person in a period, in words they can read in ten
seconds. With no per-job approval this is how the person stays in control: every application sent,
every role skipped and the plain reason why."""

import uuid
from collections import Counter
from datetime import datetime, timedelta
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.autoapply import campaign, delivery, pipeline
from app.models import Application, JobPosting, SubmissionAttempt


def _short(reason: str | None) -> str:
    text = (reason or "").strip()
    return text[:140] or "It did not fit your search."


async def build(
    db: AsyncSession, user_id: uuid.UUID, now: datetime, hours: int = 24
) -> dict[str, Any]:
    since = now - timedelta(hours=hours)
    rows = (
        await db.execute(
            select(Application, JobPosting)
            .join(JobPosting, JobPosting.id == Application.posting_id)
            .where(Application.user_id == user_id, Application.updated_at >= since)
            .order_by(Application.updated_at.desc())
        )
    ).all()
    ids = [a.id for a, _ in rows if a.status in ("submitted", "sent_email")]
    by_app: dict[uuid.UUID, list[SubmissionAttempt]] = {}
    if ids:
        for t in (
            await db.execute(
                select(SubmissionAttempt)
                .where(SubmissionAttempt.application_id.in_(ids))
                .order_by(SubmissionAttempt.claimed_at)
            )
        ).scalars():
            by_app.setdefault(t.application_id, []).append(t)
    prof = await campaign.get_profile(db, user_id)
    counts: Counter[str] = Counter()
    sent: list[dict[str, str]] = []
    skipped: list[dict[str, str]] = []
    failed: list[dict[str, str]] = []
    for app, posting in rows:
        item = {"company": posting.company, "title": posting.title}
        if app.status in ("submitted", "sent_email"):
            counts["sent"] += 1
            p = delivery.proof(app, by_app.get(app.id, []))
            if p is not None:
                counts["proven"] += 1
            sent.append({**item, "proof": p["level"] if p else ""})
        elif app.status == "confirmation_pending":
            counts["checking"] += 1  # not known to have arrived, so not said to be sent
        elif app.status == "skipped":
            counts["skipped"] += 1
            skipped.append({**item, "reason": _short(app.skip_reason)})
        elif app.status == "failed":
            counts["failed"] += 1
            failed.append({**item, "reason": _short(app.skip_reason)})
        elif app.status == "eligible" and prof is not None and pipeline.unpicked(app, prof):
            counts["for_you"] += 1  # a match waiting for their yes or no
        elif app.status in ("queued", "sending", "eligible", "needs_answer"):
            counts["waiting"] += 1
        elif app.status in ("apply_yourself", "needs_input"):
            counts["for_you"] += 1
    return {
        "since": since,
        "hours": hours,
        "sent": counts["sent"],
        "proven": counts["proven"],
        "checking": counts["checking"],
        "skipped": counts["skipped"],
        "failed": counts["failed"],
        "waiting": counts["waiting"],
        "for_you": counts["for_you"],
        "sent_items": sent[:20],
        "skipped_items": skipped[:20],
        "failed_items": failed[:20],
    }
