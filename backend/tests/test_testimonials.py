"""Testimonials: asked once after a first interview, shown only when allowed and approved."""

import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Application, JobPosting, User


async def _interviewed(db: AsyncSession, email: str) -> None:
    user = (await db.execute(select(User).where(User.email == email))).scalar_one()
    p = JobPosting(canonical_key=f"t-{user.id}", company="Acme", title="PM", description="")
    db.add(p)
    await db.flush()
    db.add(
        Application(
            user_id=user.id, posting_id=p.id, status="submitted", recruiting_stage="invited"
        )
    )
    await db.commit()


@pytest.fixture
async def boss(new_client, staff_sign_in, settings):  # type: ignore[no-untyped-def]
    settings.admin_emails = "boss@example.com"
    async with new_client() as c:
        await staff_sign_in(c, "boss@example.com")
        yield c


async def test_asked_only_after_an_interview_and_shown_only_when_allowed_and_approved(  # type: ignore[no-untyped-def]
    new_client, sign_in, db, boss
):
    async with new_client() as c:
        await sign_in(c, "ada@example.com")
        assert (await c.get("/api/autoapply/testimonial")).json() == {"ask": False, "mine": None}
        await _interviewed(db, "ada@example.com")
        assert (await c.get("/api/autoapply/testimonial")).json()["ask"] is True
        short = await c.put("/api/autoapply/testimonial", json={"quote": "ok"})
        assert short.status_code == 422
        r = await c.put(
            "/api/autoapply/testimonial",
            json={
                "quote": "I got my first interview in a week.",
                "display_name": "Ada",
                "allow_public": True,
            },
        )
        assert r.status_code == 200 and r.json()["status"] == "pending"
        state = (await c.get("/api/autoapply/testimonial")).json()
        assert state["ask"] is False and state["mine"]["quote"].startswith("I got")
        listed = (await boss.get("/api/admin/testimonials")).json()
        assert len(listed) == 1 and listed[0]["status"] == "pending"
        ok = await boss.put(
            f"/api/admin/testimonials/{listed[0]['id']}", json={"status": "approved"}
        )
        assert ok.status_code == 200 and ok.json() == {"status": "approved"}

    async with new_client() as c:
        await sign_in(c, "bo@example.com")
        await c.put(
            "/api/autoapply/testimonial",
            json={"quote": "Helpful, kept this to myself.", "allow_public": False},
        )
        listed = (await boss.get("/api/admin/testimonials")).json()
        r = await boss.put(
            f"/api/admin/testimonials/{listed[0]['id']}", json={"status": "approved"}
        )
        assert r.status_code == 409
