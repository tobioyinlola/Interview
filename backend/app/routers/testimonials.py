"""Testimonials: ask once, after a person's first interview, what Auto-Apply did for them. They say
whether it may be shown publicly; an admin approves anything that is."""

import uuid
from typing import Any

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db import get_db
from app.deps import current_user, require_admin
from app.errors import ApiError
from app.models import Application, Testimonial, User

router = APIRouter(tags=["testimonials"])
INTERVIEW_STAGES = ("invited", "interview_scheduled")


class TestimonialIn(BaseModel):
    __test__ = False
    quote: str = Field(min_length=10, max_length=1000)
    display_name: str = Field(default="", max_length=80)
    allow_public: bool = False


class TestimonialOut(BaseModel):
    __test__ = False
    quote: str
    display_name: str
    allow_public: bool
    status: str


class TestimonialState(BaseModel):
    __test__ = False
    ask: bool  # show the prompt now
    mine: TestimonialOut | None


class StatusIn(BaseModel):
    status: str = Field(pattern="^(approved|hidden|pending)$")


def _out(t: Testimonial) -> TestimonialOut:
    return TestimonialOut(
        quote=t.quote, display_name=t.display_name, allow_public=t.allow_public, status=t.status
    )


@router.get("/api/autoapply/testimonial")
async def state(
    user: User = Depends(current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
) -> TestimonialState:
    mine = (
        await db.execute(select(Testimonial).where(Testimonial.user_id == user.id))
    ).scalar_one_or_none()
    interviewed = (
        await db.execute(
            select(func.count())
            .select_from(Application)
            .where(
                Application.user_id == user.id, Application.recruiting_stage.in_(INTERVIEW_STAGES)
            )
        )
    ).scalar_one()
    return TestimonialState(ask=mine is None and interviewed > 0, mine=_out(mine) if mine else None)


@router.put("/api/autoapply/testimonial")
async def save(
    body: TestimonialIn,
    user: User = Depends(current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
) -> TestimonialOut:
    row = (
        await db.execute(select(Testimonial).where(Testimonial.user_id == user.id))
    ).scalar_one_or_none()
    if row is None:
        row = Testimonial(user_id=user.id, quote="")
        db.add(row)
    row.quote = body.quote.strip()
    row.display_name = body.display_name.strip()
    row.allow_public = body.allow_public
    row.status = "pending"  # an edit is looked at again
    await db.commit()
    return _out(row)


@router.get("/api/admin/testimonials")
async def admin_list(
    _: User = Depends(require_admin),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
) -> list[dict[str, Any]]:
    rows = (
        (await db.execute(select(Testimonial).order_by(Testimonial.created_at.desc()).limit(200)))
        .scalars()
        .all()
    )
    return [
        {
            "id": str(t.id),
            "quote": t.quote,
            "display_name": t.display_name,
            "allow_public": t.allow_public,
            "status": t.status,
            "created_at": t.created_at,
        }
        for t in rows
    ]


@router.put("/api/admin/testimonials/{testimonial_id}")
async def admin_set(
    testimonial_id: str,
    body: StatusIn,
    _: User = Depends(require_admin),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
) -> dict[str, str]:
    try:
        tid = uuid.UUID(testimonial_id)
    except ValueError:
        raise ApiError(404, "not_found", "No such testimonial.") from None
    row = await db.get(Testimonial, tid)
    if row is None:
        raise ApiError(404, "not_found", "No such testimonial.")
    if body.status == "approved" and not row.allow_public:
        raise ApiError(409, "not_allowed", "The person did not allow this to be shown publicly.")
    row.status = body.status
    await db.commit()
    return {"status": row.status}
