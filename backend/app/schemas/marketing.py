"""Segments, tags and in-app announcements, as the back office and the app see them."""

import uuid
from datetime import datetime
from typing import Any

from pydantic import BaseModel, Field


class TagOut(BaseModel):
    tag: str
    label: str
    source: str  # auto | manual


class TagInfo(BaseModel):
    tag: str
    label: str
    group: str
    description: str
    source: str
    people: int


class TagIn(BaseModel):
    tag: str = Field(min_length=1, max_length=40)


class TagsOut(BaseModel):
    tags: list[TagInfo]
    people_tagged: int


class FieldOp(BaseModel):
    value: str
    label: str


class FieldOption(BaseModel):
    value: str
    label: str


class FieldOut(BaseModel):
    key: str
    label: str
    group: str
    kind: str  # number | bool | choice | text | tag
    hint: str
    unit: str
    options: list[FieldOption]
    ops: list[FieldOp]


class BuilderOut(BaseModel):
    fields: list[FieldOut]
    tags: list[TagInfo]
    platforms: list[FieldOption]


class PersonOut(BaseModel):
    id: str
    email: str
    name: str | None


class RulesIn(BaseModel):
    rules: dict[str, Any]


class SegmentPreviewOut(BaseModel):
    count: int
    total: int
    summary: str
    sample: list[PersonOut]


class SegmentIn(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    description: str = Field(default="", max_length=300)
    rules: dict[str, Any]


class UserSegmentOut(BaseModel):
    id: str
    name: str
    description: str
    rules: dict[str, Any]
    summary: str
    people: int
    used_by: int  # announcements that target it
    updated_at: str


class SegmentListOut(BaseModel):
    total_people: int
    segments: list[UserSegmentOut]


class TaggedOut(BaseModel):
    tag: str
    newly_tagged: int


class AnnouncementIn(BaseModel):
    title: str = Field(max_length=100)
    body: str = Field(default="", max_length=500)
    kind: str = "info"
    cta_label: str | None = None
    cta_url: str | None = None
    segment_id: uuid.UUID | None = None
    platforms: list[str] = []
    starts_at: datetime | None = None  # none: now
    ends_at: datetime | None = None
    show_days: int | None = None
    dismissible: bool = True


class AnnouncementStats(BaseModel):
    audience: int
    reached: int
    views: int
    dismissed: int
    clicked: int
    by_platform: dict[str, int]


class AnnouncementOut(BaseModel):
    id: str
    title: str
    body: str
    kind: str
    cta_label: str | None
    cta_url: str | None
    segment_id: str | None
    segment_name: str | None
    platforms: list[str]
    starts_at: str
    ends_at: str | None
    show_days: int | None
    dismissible: bool
    status: str  # scheduled | live | paused | ended
    stats: AnnouncementStats


class AnnouncementListOut(BaseModel):
    items: list[AnnouncementOut]


class NoticeOut(BaseModel):
    """What the app shows a person."""

    id: str
    title: str
    body: str
    kind: str
    cta_label: str | None
    cta_url: str | None
    dismissible: bool
    ends_at: str | None


class NoticesOut(BaseModel):
    items: list[NoticeOut]


class ReceiptIn(BaseModel):
    platform: str = "web"
