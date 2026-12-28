"""Marketing, in the back office: segments (who), tags (what we know about them) and in-app
announcements (what they see). Plus the two small endpoints the app itself uses to show them."""

import uuid
from datetime import datetime
from typing import Any

from fastapi import APIRouter, Depends, Query
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db import get_db
from app.deps import current_user, require_admin
from app.errors import ApiError
from app.models import Announcement, EmailCampaign, Segment, User, UserTag
from app.routers.admin import get_admin_db
from app.routers.autoapply import get_now
from app.schemas.marketing import (
    AnnouncementIn,
    AnnouncementListOut,
    AnnouncementOut,
    AnnouncementStats,
    BuilderOut,
    FieldOption,
    NoticeOut,
    NoticesOut,
    PersonOut,
    ReceiptIn,
    RulesIn,
    SegmentIn,
    SegmentListOut,
    SegmentPreviewOut,
    TaggedOut,
    TagIn,
    TagsOut,
    UserSegmentOut,
)
from app.services import announcements as ann
from app.services import marketing_mail, segments, tags
from app.services.analytics import PLATFORMS
from app.services.events import record_from

admin_router = APIRouter(prefix="/api/admin/marketing", tags=["admin"])
router = APIRouter(prefix="/api/announcements", tags=["announcements"])


def _bad(message: str) -> ApiError:
    return ApiError(422, "invalid", message)


def _rules(raw: dict[str, Any]) -> dict[str, Any]:
    try:
        return segments.clean(raw)
    except ValueError as e:
        raise _bad(str(e)) from e


def _person(u: User) -> PersonOut:
    return PersonOut(id=str(u.id), email=u.email, name=u.full_name)


async def _total(db: AsyncSession) -> int:
    return int((await db.execute(select(func.count()).select_from(User))).scalar() or 0)


# ------------------------------------------------------------------ what the builders offer


@admin_router.get("/builder")
async def builder(
    _: User = Depends(require_admin),  # noqa: B008
    db: AsyncSession = Depends(get_admin_db),  # noqa: B008
) -> BuilderOut:
    return BuilderOut.model_validate(
        {
            "fields": segments.catalog(),
            "tags": await tags.catalog(db),
            "platforms": [
                FieldOption(value=k, label=segments.PLATFORM_LABELS[k]) for k in PLATFORMS
            ],
        }
    )


# ------------------------------------------------------------------ segments


async def _segment_out(db: AsyncSession, s: Segment, now: datetime) -> UserSegmentOut:
    used = int(
        (
            await db.execute(
                select(func.count())
                .select_from(Announcement)
                .where(Announcement.segment_id == s.id)
            )
        ).scalar()
        or 0
    )
    return UserSegmentOut(
        id=str(s.id),
        name=s.name,
        description=s.description,
        rules=s.rules,
        summary=segments.describe(s.rules),
        people=await segments.count(db, s.rules, now),
        used_by=used,
        updated_at=s.updated_at.isoformat(),
    )


@admin_router.post("/segments/preview")
async def preview(
    body: RulesIn,
    _: User = Depends(require_admin),  # noqa: B008
    db: AsyncSession = Depends(get_admin_db),  # noqa: B008
    now: datetime = Depends(get_now),  # noqa: B008
) -> SegmentPreviewOut:
    """Who a set of rules would pick right now, before anything is saved."""
    rules = _rules(body.rules)
    return SegmentPreviewOut(
        count=await segments.count(db, rules, now),
        total=await _total(db),
        summary=segments.describe(rules),
        sample=[_person(u) for u in await segments.sample(db, rules, now)],
    )


@admin_router.get("/segments")
async def list_segments(
    _: User = Depends(require_admin),  # noqa: B008
    db: AsyncSession = Depends(get_admin_db),  # noqa: B008
    now: datetime = Depends(get_now),  # noqa: B008
) -> SegmentListOut:
    rows = (await db.execute(select(Segment).order_by(Segment.name))).scalars().all()
    return SegmentListOut(
        total_people=await _total(db),
        segments=[await _segment_out(db, s, now) for s in rows],
    )


async def _named(db: AsyncSession, name: str, keep: uuid.UUID | None = None) -> None:
    q = select(Segment.id).where(func.lower(Segment.name) == name.lower())
    hit = (await db.execute(q)).scalar()
    if hit is not None and hit != keep:
        raise _bad("A segment with that name already exists.")


@admin_router.post("/segments", status_code=201)
async def create_segment(
    body: SegmentIn,
    admin: User = Depends(require_admin),  # noqa: B008
    db: AsyncSession = Depends(get_admin_db),  # noqa: B008
    now: datetime = Depends(get_now),  # noqa: B008
) -> UserSegmentOut:
    name = body.name.strip()
    if not name:
        raise _bad("Give the segment a name.")
    await _named(db, name)
    s = Segment(
        name=name,
        description=body.description.strip(),
        rules=_rules(body.rules),
        created_at=now,
        updated_at=now,
    )
    db.add(s)
    await db.commit()
    await record_from(db, "admin.segment_created", actor_id=admin.id, segment=name)
    return await _segment_out(db, s, now)


async def _segment(db: AsyncSession, segment_id: uuid.UUID) -> Segment:
    s = await db.get(Segment, segment_id)
    if s is None:
        raise ApiError(404, "not_found", "Not found.")
    return s


@admin_router.put("/segments/{segment_id}")
async def update_segment(
    segment_id: uuid.UUID,
    body: SegmentIn,
    admin: User = Depends(require_admin),  # noqa: B008
    db: AsyncSession = Depends(get_admin_db),  # noqa: B008
    now: datetime = Depends(get_now),  # noqa: B008
) -> UserSegmentOut:
    s = await _segment(db, segment_id)
    name = body.name.strip()
    if not name:
        raise _bad("Give the segment a name.")
    await _named(db, name, keep=s.id)
    s.name, s.description, s.rules = name, body.description.strip(), _rules(body.rules)
    s.updated_at = now
    await db.commit()
    await record_from(db, "admin.segment_updated", actor_id=admin.id, segment=name)
    return await _segment_out(db, s, now)


@admin_router.delete("/segments/{segment_id}", status_code=204)
async def delete_segment(
    segment_id: uuid.UUID,
    admin: User = Depends(require_admin),  # noqa: B008
    db: AsyncSession = Depends(get_admin_db),  # noqa: B008
) -> None:
    """Announcements that used it stop being limited to it, so they are paused, not shown to all."""
    s = await _segment(db, segment_id)
    for a in (
        await db.execute(select(Announcement).where(Announcement.segment_id == s.id))
    ).scalars():
        a.paused = True
    for c in (
        await db.execute(select(EmailCampaign).where(EmailCampaign.segment_id == s.id))
    ).scalars():
        c.segment_lost = True
        if c.status in marketing_mail.LIVE:
            c.status = "paused"
    name = s.name
    await db.delete(s)
    await db.commit()
    await record_from(db, "admin.segment_deleted", actor_id=admin.id, segment=name)


@admin_router.get("/segments/{segment_id}/people")
async def segment_people(
    segment_id: uuid.UUID,
    limit: int = Query(default=25, ge=1, le=100),
    _: User = Depends(require_admin),  # noqa: B008
    db: AsyncSession = Depends(get_admin_db),  # noqa: B008
    now: datetime = Depends(get_now),  # noqa: B008
) -> list[PersonOut]:
    s = await _segment(db, segment_id)
    return [_person(u) for u in await segments.sample(db, s.rules, now, limit)]


@admin_router.post("/segments/{segment_id}/tag", status_code=201)
async def tag_segment(
    segment_id: uuid.UUID,
    body: TagIn,
    admin: User = Depends(require_admin),  # noqa: B008
    db: AsyncSession = Depends(get_admin_db),  # noqa: B008
    now: datetime = Depends(get_now),  # noqa: B008
) -> TaggedOut:
    """Put a tag on everyone the segment holds right now."""
    s = await _segment(db, segment_id)
    try:
        tag = tags.clean_tag(body.tag)
    except ValueError as e:
        raise _bad(str(e)) from e
    n = await tags.tag_segment(db, tag, s.rules, now)
    await db.commit()
    await record_from(db, "admin.tagged_segment", actor_id=admin.id, tag=tag, people=n)
    return TaggedOut(tag=tag, newly_tagged=n)


# ------------------------------------------------------------------ tags


@admin_router.get("/tags")
async def list_tags(
    _: User = Depends(require_admin),  # noqa: B008
    db: AsyncSession = Depends(get_admin_db),  # noqa: B008
) -> TagsOut:
    tagged = int(
        (await db.execute(select(func.count(func.distinct(UserTag.user_id))))).scalar() or 0
    )
    return TagsOut.model_validate({"tags": await tags.catalog(db), "people_tagged": tagged})


@admin_router.post("/tags/refresh")
async def refresh_tags(
    _: User = Depends(require_admin),  # noqa: B008
    db: AsyncSession = Depends(get_admin_db),  # noqa: B008
    now: datetime = Depends(get_now),  # noqa: B008
) -> TagsOut:
    """Work the automatic tags out again now, instead of waiting for the next pass."""
    await tags.refresh_auto(db, now)
    return await list_tags(_, db)


@admin_router.delete("/tags/{tag}", status_code=204)
async def delete_tag(
    tag: str,
    admin: User = Depends(require_admin),  # noqa: B008
    db: AsyncSession = Depends(get_admin_db),  # noqa: B008
) -> None:
    """Take one of your own tags off everyone."""
    n = await tags.remove_manual(db, tag)
    await db.commit()
    await record_from(db, "admin.tag_deleted", actor_id=admin.id, tag=tag, people=n)


@admin_router.post("/users/{user_id}/tags", status_code=201)
async def tag_user(
    user_id: uuid.UUID,
    body: TagIn,
    admin: User = Depends(require_admin),  # noqa: B008
    db: AsyncSession = Depends(get_admin_db),  # noqa: B008
    now: datetime = Depends(get_now),  # noqa: B008
) -> TaggedOut:
    if await db.get(User, user_id) is None:
        raise ApiError(404, "not_found", "Not found.")
    try:
        tag = tags.clean_tag(body.tag)
    except ValueError as e:
        raise _bad(str(e)) from e
    n = await tags.add_manual(db, tag, [user_id], now)
    await db.commit()
    await record_from(db, "admin.tagged_user", actor_id=admin.id, user_id=user_id, tag=tag)
    return TaggedOut(tag=tag, newly_tagged=n)


@admin_router.delete("/users/{user_id}/tags/{tag}", status_code=204)
async def untag_user(
    user_id: uuid.UUID,
    tag: str,
    admin: User = Depends(require_admin),  # noqa: B008
    db: AsyncSession = Depends(get_admin_db),  # noqa: B008
) -> None:
    await tags.remove_manual(db, tag, user_id)
    await db.commit()
    await record_from(db, "admin.untagged_user", actor_id=admin.id, user_id=user_id, tag=tag)


# ------------------------------------------------------------------ announcements


async def _ann_out(db: AsyncSession, a: Announcement, now: datetime) -> AnnouncementOut:
    seg = await db.get(Segment, a.segment_id) if a.segment_id else None
    return AnnouncementOut(
        id=str(a.id),
        title=a.title,
        body=a.body,
        kind=a.kind,
        cta_label=a.cta_label,
        cta_url=a.cta_url,
        segment_id=str(a.segment_id) if a.segment_id else None,
        segment_name=seg.name if seg else None,
        platforms=list(a.platforms or []),
        starts_at=a.starts_at.isoformat(),
        ends_at=a.ends_at.isoformat() if a.ends_at else None,
        show_days=a.show_days,
        dismissible=a.dismissible,
        status=ann.status(a, now),
        stats=AnnouncementStats.model_validate(await ann.stats(db, a, now)),
    )


async def _fields(db: AsyncSession, body: AnnouncementIn, now: datetime) -> dict[str, Any]:
    try:
        f = ann.clean(body.model_dump(), now)
    except ValueError as e:
        raise _bad(str(e)) from e
    if f["segment_id"] is not None and await db.get(Segment, f["segment_id"]) is None:
        raise _bad("That segment no longer exists.")
    return f


@admin_router.get("/announcements")
async def list_announcements(
    _: User = Depends(require_admin),  # noqa: B008
    db: AsyncSession = Depends(get_admin_db),  # noqa: B008
    now: datetime = Depends(get_now),  # noqa: B008
) -> AnnouncementListOut:
    rows = (
        (await db.execute(select(Announcement).order_by(Announcement.starts_at.desc())))
        .scalars()
        .all()
    )
    return AnnouncementListOut(items=[await _ann_out(db, a, now) for a in rows])


@admin_router.post("/announcements", status_code=201)
async def create_announcement(
    body: AnnouncementIn,
    admin: User = Depends(require_admin),  # noqa: B008
    db: AsyncSession = Depends(get_admin_db),  # noqa: B008
    now: datetime = Depends(get_now),  # noqa: B008
) -> AnnouncementOut:
    a = Announcement(**await _fields(db, body, now), created_at=now, updated_at=now)
    db.add(a)
    await db.commit()
    await record_from(db, "admin.announcement_created", actor_id=admin.id, title=a.title)
    return await _ann_out(db, a, now)


async def _ann(db: AsyncSession, ann_id: uuid.UUID) -> Announcement:
    a = await db.get(Announcement, ann_id)
    if a is None:
        raise ApiError(404, "not_found", "Not found.")
    return a


@admin_router.put("/announcements/{ann_id}")
async def update_announcement(
    ann_id: uuid.UUID,
    body: AnnouncementIn,
    admin: User = Depends(require_admin),  # noqa: B008
    db: AsyncSession = Depends(get_admin_db),  # noqa: B008
    now: datetime = Depends(get_now),  # noqa: B008
) -> AnnouncementOut:
    a = await _ann(db, ann_id)
    for k, v in (await _fields(db, body, now)).items():
        setattr(a, k, v)
    a.updated_at = now
    await db.commit()
    await record_from(db, "admin.announcement_updated", actor_id=admin.id, title=a.title)
    return await _ann_out(db, a, now)


@admin_router.post("/announcements/{ann_id}/pause")
async def pause_announcement(
    ann_id: uuid.UUID,
    admin: User = Depends(require_admin),  # noqa: B008
    db: AsyncSession = Depends(get_admin_db),  # noqa: B008
    now: datetime = Depends(get_now),  # noqa: B008
) -> AnnouncementOut:
    a = await _ann(db, ann_id)
    a.paused = True
    await db.commit()
    await record_from(db, "admin.announcement_paused", actor_id=admin.id, title=a.title)
    return await _ann_out(db, a, now)


@admin_router.post("/announcements/{ann_id}/resume")
async def resume_announcement(
    ann_id: uuid.UUID,
    admin: User = Depends(require_admin),  # noqa: B008
    db: AsyncSession = Depends(get_admin_db),  # noqa: B008
    now: datetime = Depends(get_now),  # noqa: B008
) -> AnnouncementOut:
    a = await _ann(db, ann_id)
    a.paused = False
    await db.commit()
    await record_from(db, "admin.announcement_resumed", actor_id=admin.id, title=a.title)
    return await _ann_out(db, a, now)


@admin_router.delete("/announcements/{ann_id}", status_code=204)
async def delete_announcement(
    ann_id: uuid.UUID,
    admin: User = Depends(require_admin),  # noqa: B008
    db: AsyncSession = Depends(get_admin_db),  # noqa: B008
) -> None:
    a = await _ann(db, ann_id)
    title = a.title
    await db.delete(a)
    await db.commit()
    await record_from(db, "admin.announcement_deleted", actor_id=admin.id, title=title)


# ------------------------------------------------------------------ what the app uses


@router.get("/active")
async def active(
    platform: str = Query(default="web", max_length=16),
    user: User = Depends(current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
    now: datetime = Depends(get_now),  # noqa: B008
) -> NoticesOut:
    """What this person should see now, the same on every device they use."""
    rows = await ann.active_for(db, user.id, platform, now)
    return NoticesOut(
        items=[
            NoticeOut(
                id=str(a.id),
                title=a.title,
                body=a.body,
                kind=a.kind,
                cta_label=a.cta_label,
                cta_url=a.cta_url,
                dismissible=a.dismissible,
                ends_at=a.ends_at.isoformat() if a.ends_at else None,
            )
            for a in rows
        ]
    )


async def _receipt(
    fn: Any, ann_id: uuid.UUID, body: ReceiptIn, user: User, db: AsyncSession, now: datetime
) -> None:
    if not await fn(db, ann_id, user.id, body.platform, now):
        raise ApiError(404, "not_found", "Not found.")
    await db.commit()


@router.post("/{ann_id}/seen", status_code=204)
async def seen(
    ann_id: uuid.UUID,
    body: ReceiptIn,
    user: User = Depends(current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
    now: datetime = Depends(get_now),  # noqa: B008
) -> None:
    await _receipt(ann.seen, ann_id, body, user, db, now)


@router.post("/{ann_id}/dismiss", status_code=204)
async def dismiss(
    ann_id: uuid.UUID,
    body: ReceiptIn,
    user: User = Depends(current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
    now: datetime = Depends(get_now),  # noqa: B008
) -> None:
    await _receipt(ann.dismissed, ann_id, body, user, db, now)


@router.post("/{ann_id}/click", status_code=204)
async def click(
    ann_id: uuid.UUID,
    body: ReceiptIn,
    user: User = Depends(current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
    now: datetime = Depends(get_now),  # noqa: B008
) -> None:
    await _receipt(ann.clicked, ann_id, body, user, db, now)
