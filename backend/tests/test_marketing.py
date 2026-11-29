"""Segments, tags and in-app announcements: the rules pick the right people, tags follow what
people do, and an announcement reaches the right person on every device, for as long as it should."""

import uuid
from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import select

from app.models import (
    ClientEvent,
    Note,
    PracticeSession,
    User,
    UserTag,
)
from app.services import announcements as ann
from app.services import segments, tags

NOW = datetime.now(UTC)


@pytest.fixture
async def boss(new_client, staff_sign_in, settings):
    settings.admin_emails = "boss@example.com"
    async with new_client() as c:
        await staff_sign_in(c, "boss@example.com")
        yield c


async def person(db, email, *, days=1, onboarded=True, cv=False, sessions=0, **kw):
    u = User(
        email=email,
        created_at=NOW - timedelta(days=days),
        onboarded_at=NOW if onboarded else None,
        referral_code=uuid.uuid4().hex[:8],
        **kw,
    )
    db.add(u)
    await db.flush()
    if cv:
        db.add(Note(user_id=u.id, content="Ten years in product."))
    for _ in range(sessions):
        db.add(
            PracticeSession(
                user_id=u.id,
                consent_confirmed_at=NOW,
                started_at=NOW - timedelta(hours=1),
                status="ended",
                scoring_status="ready",
            )
        )
    await db.commit()
    return u


def rules(*conds, match="all"):
    return {"match": match, "conditions": [{"field": f, "op": o, "value": v} for f, o, v in conds]}


async def who(db, r):
    got = await db.execute(select(User.email).where(segments.where(segments.clean(r), NOW)))
    return {e for (e,) in got}


# ------------------------------------------------------------------ the rule engine


async def test_rules_pick_people_by_journey_and_activity(db):
    await person(db, "new@x.com", days=2)
    await person(db, "old@x.com", days=40, sessions=3, cv=True)
    await person(db, "mid@x.com", days=10, onboarded=False)
    assert await who(db, rules(("signed_up_days", "<=", 7))) == {"new@x.com"}
    assert await who(db, rules(("practice_sessions", ">=", 1))) == {"old@x.com"}
    assert await who(db, rules(("has_cv", "is", True))) == {"old@x.com"}
    assert await who(db, rules(("onboarded", "is", False))) == {"mid@x.com"}
    assert await who(db, rules(("practice_sessions", "=", 0), ("signed_up_days", ">=", 5))) == {
        "mid@x.com"
    }
    both = rules(("signed_up_days", "<=", 7), ("has_cv", "is", True), match="any")
    assert await who(db, both) == {"new@x.com", "old@x.com"}
    assert len(await who(db, {"match": "all", "conditions": []})) == 3


async def test_rules_know_the_platform_people_use_and_how_they_arrived(db):
    a = await person(db, "app@x.com", attribution={"method": "google", "utm_campaign": "Spring"})
    await person(db, "web@x.com")
    db.add(
        ClientEvent(
            ts=NOW,
            device_id="d" * 8,
            session_id="s" * 8,
            user_id=a.id,
            name="app_open",
            platform="android",
            form_factor="phone",
        )
    )
    await db.commit()
    assert await who(db, rules(("platform", "is", "android"))) == {"app@x.com"}
    assert await who(db, rules(("platform", "is_not", "android"))) == {"web@x.com"}
    assert await who(db, rules(("signup_method", "is", "google"))) == {"app@x.com"}
    assert await who(db, rules(("signup_method", "is", "password"))) == {"web@x.com"}
    assert await who(db, rules(("utm_campaign", "is", "spring"))) == {"app@x.com"}


async def test_rules_that_make_no_sense_are_refused_with_a_plain_message():
    for bad in (
        {"match": "all", "conditions": [{"field": "nope", "op": "is", "value": 1}]},
        {"match": "all", "conditions": [{"field": "has_cv", "op": ">=", "value": True}]},
        {"match": "all", "conditions": [{"field": "signed_up_days", "op": "<=", "value": "x"}]},
        {"match": "all", "conditions": [{"field": "platform", "op": "is", "value": "palm"}]},
        {"match": "sometimes", "conditions": []},
    ):
        with pytest.raises(ValueError):
            segments.clean(bad)
    ok = segments.clean(rules(("signed_up_days", "<=", 7), ("has_cv", "is", False)))
    assert segments.describe(ok) == "Joined at most 7 days ago and Has uploaded a CV: no"


# ------------------------------------------------------------------ tags


async def test_automatic_tags_follow_what_people_do(db):
    a = await person(db, "fresh@x.com", days=1, onboarded=False)
    b = await person(db, "regular@x.com", days=60, sessions=6, cv=True)
    await tags.refresh_auto(db, NOW)
    have = {(u, t) for u, t in (await db.execute(select(UserTag.user_id, UserTag.tag))).all()}
    assert (a.id, "new-this-week") in have and (a.id, "no-cv") in have
    assert (a.id, "onboarding-unfinished") in have
    assert (b.id, "power-user") in have and (b.id, "autoapply-ready") in have
    assert (b.id, "new-this-week") not in have
    # when they change, the tags change with them
    db.add(Note(user_id=a.id, content="cv"))
    await db.commit()
    await tags.refresh_auto(db, NOW)
    now_have = {
        t for (t,) in (await db.execute(select(UserTag.tag).where(UserTag.user_id == a.id)))
    }
    assert "no-cv" not in now_have and "autoapply-ready" in now_have


async def test_manual_tags_stay_when_automatic_ones_are_refreshed(db):
    u = await person(db, "vip@x.com")
    assert tags.clean_tag(" Beta Tester ") == "beta-tester"
    with pytest.raises(ValueError):
        tags.clean_tag("no-cv")  # an automatic tag's name
    await tags.add_manual(db, "beta-tester", [u.id], NOW)
    await db.commit()
    await tags.refresh_auto(db, NOW)
    assert {t["tag"] for t in await tags.for_user(db, u.id)} >= {"beta-tester", "new-this-week"}
    assert await who(db, rules(("tag", "has", "beta-tester"))) == {"vip@x.com"}


# ------------------------------------------------------------------ announcements


async def make_ann(db, **kw):
    f = ann.clean({"title": "Hello", "body": "Body", **kw}, NOW)
    a = ann_model(**f)
    db.add(a)
    await db.commit()
    return a


def ann_model(**f):
    from app.models import Announcement

    return Announcement(**f, created_at=NOW, updated_at=NOW)


async def test_an_announcement_reaches_the_right_person_on_the_right_device(db):
    from app.models import Segment

    u = await person(db, "u@x.com", days=2)
    v = await person(db, "v@x.com", days=50)
    seg = Segment(name="New", rules=rules(("signed_up_days", "<=", 7)), description="")
    db.add(seg)
    await db.commit()
    everyone = await make_ann(db, title="For all")
    only_new = await make_ann(db, title="For new", segment_id=seg.id)
    phones = await make_ann(db, title="Phones", platforms=["android", "ios"])
    titles = lambda rows: {a.title for a in rows}  # noqa: E731
    assert titles(await ann.active_for(db, u.id, "web", NOW)) == {"For all", "For new"}
    assert titles(await ann.active_for(db, v.id, "web", NOW)) == {"For all"}
    assert titles(await ann.active_for(db, u.id, "android", NOW)) == {
        "For all",
        "For new",
        "Phones",
    }
    assert titles(await ann.active_for(db, u.id, "nonsense", NOW)) == {"For all", "For new"}
    assert everyone.id and only_new.id and phones.id


async def test_timeline_and_duration(db):
    u = await person(db, "u@x.com")
    soon = await make_ann(db, title="Soon", starts_at=NOW + timedelta(days=1))
    over = await make_ann(
        db, title="Over", starts_at=NOW - timedelta(days=3), ends_at=NOW - timedelta(days=1)
    )
    short = await make_ann(db, title="Three days", show_days=3)
    paused = await make_ann(db, title="Paused")
    paused.paused = True
    await db.commit()
    assert {a.title for a in await ann.active_for(db, u.id, "web", NOW)} == {"Three days"}
    assert [ann.status(a, NOW) for a in (soon, over, short, paused)] == [
        "scheduled", "ended", "live", "paused",
    ]  # fmt: skip
    # the three days run from the moment this person first sees it
    await ann.seen(db, short.id, u.id, "web", NOW - timedelta(days=2))
    await db.commit()
    assert await ann.active_for(db, u.id, "web", NOW)
    later = await ann.active_for(db, u.id, "web", NOW + timedelta(days=2))
    assert {a.title for a in later} == {"Soon"}  # not "Three days": its three days are over


async def test_seen_dismissed_and_clicked_are_counted_across_devices(db):
    u = await person(db, "u@x.com")
    a = await make_ann(db, cta_label="Open", cta_url="/settings")
    await ann.seen(db, a.id, u.id, "web", NOW)
    await ann.seen(db, a.id, u.id, "android", NOW)
    await ann.clicked(db, a.id, u.id, "android", NOW)
    await db.commit()
    s = await ann.stats(db, a, NOW)
    assert (s["reached"], s["views"], s["clicked"], s["dismissed"]) == (1, 2, 1, 0)
    assert s["by_platform"] == {"web": 1, "android": 1}
    assert await ann.active_for(db, u.id, "web", NOW)
    await ann.dismissed(db, a.id, u.id, "web", NOW)
    await db.commit()
    assert not await ann.active_for(db, u.id, "ios", NOW), "closed once, closed on every device"


def test_announcements_are_checked():
    for bad in (
        {"title": ""},
        {"title": "x", "cta_label": "Go"},
        {"title": "x", "cta_label": "Go", "cta_url": "javascript:alert(1)"},
        {"title": "x", "cta_label": "Go", "cta_url": "//evil.example"},
        {"title": "x", "platforms": ["palm"]},
        {"title": "x", "starts_at": NOW, "ends_at": NOW - timedelta(days=1)},
        {"title": "x", "show_days": 0},
        {"title": "x", "kind": "loud"},
    ):
        with pytest.raises(ValueError):
            ann.clean(bad, NOW)
    ok = ann.clean({"title": "x", "cta_label": "Go", "cta_url": "/settings"}, NOW)
    assert ok["cta_url"] == "/settings" and ok["dismissible"] is True


# ------------------------------------------------------------------ the endpoints


async def test_the_back_office_builds_and_uses_a_segment_end_to_end(boss, db, new_client, sign_in):
    await person(db, "new@x.com", days=1, attribution={"utm_campaign": "spring"})
    await person(db, "old@x.com", days=90)
    body = {"rules": rules(("utm_campaign", "is", "spring"))}
    p = (await boss.post("/api/admin/marketing/segments/preview", json=body)).json()
    assert p["count"] == 1 and p["total"] >= 2 and p["sample"][0]["email"] == "new@x.com"
    assert p["summary"] == "Campaign name is exactly spring"

    made = await boss.post(
        "/api/admin/marketing/segments",
        json={"name": "Newcomers", "description": "Spring campaign", **body},
    )
    assert made.status_code == 201 and made.json()["people"] == 1
    seg = made.json()
    dup = await boss.post("/api/admin/marketing/segments", json={"name": "newcomers", **body})
    assert dup.status_code == 422
    bad = await boss.post(
        "/api/admin/marketing/segments",
        json={"name": "Bad", "rules": rules(("signed_up_days", "<=", "x"))},
    )
    assert bad.status_code == 422 and "number" in bad.json()["error"]["message"]

    tagged = await boss.post(
        f"/api/admin/marketing/segments/{seg['id']}/tag", json={"tag": "Welcome Wave"}
    )
    assert tagged.json() == {"tag": "welcome-wave", "newly_tagged": 1}

    created = await boss.post(
        "/api/admin/marketing/announcements",
        json={
            "title": "Welcome!",
            "body": "Add your CV to get started.",
            "kind": "success",
            "cta_label": "Add CV",
            "cta_url": "/settings",
            "segment_id": seg["id"],
            "show_days": 7,
        },
    )
    assert created.status_code == 201, created.text
    a = created.json()
    assert (
        a["status"] == "live" and a["segment_name"] == "Newcomers" and a["stats"]["audience"] == 1
    )

    # the person it is for sees it, on any device; the other person does not
    async with new_client() as c:
        await sign_in(c, "new@x.com")
        got = (await c.get("/api/announcements/active", params={"platform": "ios"})).json()
        assert [n["title"] for n in got["items"]] == ["Welcome!"]
        assert (
            await c.post(f"/api/announcements/{a['id']}/seen", json={"platform": "ios"})
        ).status_code == 204
        assert (
            await c.post(f"/api/announcements/{a['id']}/click", json={"platform": "ios"})
        ).status_code == 204
        assert (
            await c.post(f"/api/announcements/{a['id']}/dismiss", json={"platform": "ios"})
        ).status_code == 204
        assert (await c.get("/api/announcements/active")).json()["items"] == []
        assert (await c.post(f"/api/announcements/{uuid.uuid4()}/seen", json={})).status_code == 404
    async with new_client() as c:
        await sign_in(c, "old@x.com")
        assert (await c.get("/api/announcements/active")).json()["items"] == []
    async with new_client() as anon:
        assert (await anon.get("/api/announcements/active")).status_code == 401

    listed = (await boss.get("/api/admin/marketing/announcements")).json()["items"][0]["stats"]
    assert (listed["reached"], listed["clicked"], listed["dismissed"]) == (1, 1, 1)

    # pause, resume, and deleting a segment pauses what used it instead of showing it to all
    assert (await boss.post(f"/api/admin/marketing/announcements/{a['id']}/pause")).json()[
        "status"
    ] == "paused"
    assert (await boss.post(f"/api/admin/marketing/announcements/{a['id']}/resume")).json()[
        "status"
    ] == "live"
    assert (await boss.delete(f"/api/admin/marketing/segments/{seg['id']}")).status_code == 204
    after = (await boss.get("/api/admin/marketing/announcements")).json()["items"][0]
    assert after["status"] == "paused" and after["segment_id"] is None


async def test_tags_show_on_people_and_can_be_added_and_removed(boss, db):
    u = await person(db, "t@x.com", days=1)
    r = await boss.post(f"/api/admin/marketing/users/{u.id}/tags", json={"tag": "vip"})
    assert r.status_code == 201 and r.json()["newly_tagged"] == 1
    assert (
        await boss.post(f"/api/admin/marketing/users/{u.id}/tags", json={"tag": "no-cv"})
    ).status_code == 422
    refreshed = (await boss.post("/api/admin/marketing/tags/refresh")).json()
    assert {t["tag"] for t in refreshed["tags"]} >= {"vip", "new-this-week", "no-cv"}
    page = (await boss.get(f"/api/admin/users/{u.id}")).json()["user"]
    assert {"vip", "new-this-week"} <= {t["tag"] for t in page["tags"]}
    row = next(
        i for i in (await boss.get("/api/admin/users")).json()["items"] if i["email"] == "t@x.com"
    )
    assert "vip" in {t["tag"] for t in row["tags"]}
    assert (await boss.delete(f"/api/admin/marketing/users/{u.id}/tags/vip")).status_code == 204
    assert "vip" not in {
        t["tag"] for t in (await boss.get(f"/api/admin/users/{u.id}")).json()["user"]["tags"]
    }
    b = (await boss.get("/api/admin/marketing/builder")).json()
    assert {f["key"] for f in b["fields"]} >= {"signed_up_days", "platform", "tag"}
    assert [p["value"] for p in b["platforms"]] == [
        "web",
        "windows",
        "macos",
        "linux",
        "android",
        "ios",
    ]


async def test_only_staff_can_use_the_marketing_endpoints(new_client, sign_in, settings):
    settings.admin_emails = "boss@example.com"
    async with new_client() as c:
        await sign_in(c, "someone@x.com")
        for path in ("builder", "segments", "tags", "announcements"):
            assert (await c.get(f"/api/admin/marketing/{path}")).status_code == 401
