"""The engagement numbers as spreadsheet files (CSV), for the back office to download."""

import csv
import io
from collections.abc import Iterable
from datetime import UTC, datetime, timedelta
from typing import Any

from sqlalchemy import distinct, func, literal, select
from sqlalchemy.dialects.postgresql import aggregate_order_by
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import ClientEvent as E
from app.models import User
from app.models import VisitCount as V
from app.services import admin_engagement as eng

MAX_ROWS = 50_000
SHEETS = {
    "daily": "Every day: people, visitors, visits and minutes",
    "website": "Website visits by day, country, source and page",
    "countries": "Countries",
    "cities": "Cities",
    "pages": "Pages: views, people and time spent",
    "features": "Features and buttons, most used first",
    "platforms": "Apps and devices",
    "visits": "Every visit: when, where, how long and which pages",
    "users": "Every signed-in person: visits, minutes, last seen",
}


def cell(v: Any) -> Any:
    """Safe in a spreadsheet: text that starts like a formula is kept as text."""
    if v is None:
        return ""
    if isinstance(v, datetime):
        return v.astimezone(UTC).strftime("%Y-%m-%d %H:%M:%S")
    if isinstance(v, str) and v[:1] in ("=", "+", "-", "@", "\t", "\r"):
        return "'" + v
    return v


def to_csv(head: list[str], rows: Iterable[Iterable[Any]]) -> str:
    out = io.StringIO()
    w = csv.writer(out)
    w.writerow(head)
    w.writerows([cell(c) for c in r] for r in rows)
    return "\ufeff" + out.getvalue()  # so Excel reads names with accents properly


async def sheet(db: AsyncSession, what: str, days: int, country: str = "") -> str:
    now = datetime.now(UTC)
    since = now - timedelta(days=days)
    w = eng.window(since, country=country)
    rows: Any
    minutes = func.coalesce(func.sum(eng.SECONDS).filter(E.name == "screen_engaged"), 0)
    if what == "daily":
        points = await eng._series(db, days, now, country)
        return to_csv(
            ["Day", "Signed-in people", "Visitors", "Visits", "Minutes"],
            [(p.day, p.users, p.devices, p.sessions, p.engaged_minutes) for p in points],
        )
    if what == "website":
        q = select(V.day, V.country, V.source, V.route, V.visits, V.views).where(
            V.day >= since.date()
        )
        if country:
            q = q.where(V.country == country)
        rows = (await db.execute(q.order_by(V.day.desc(), V.views.desc()).limit(MAX_ROWS))).all()
        return to_csv(["Day", "Country", "Came from", "Page", "Visits", "Page views"], rows)
    if what in ("countries", "cities"):
        city = what == "cities"
        places = await eng._places(db, E.city if city else E.country, w, 5000)
        return to_csv(
            ["Country", *(["City"] if city else []), "Visitors", "Signed-in people", "Visits",
             "Minutes", "Share of visits %"],
            [
                (p.country, *([p.city] if city else []), p.visitors, p.users, p.visits,
                 p.engaged_minutes, p.share_pct)
                for p in places
            ],
        )  # fmt: skip
    if what == "pages":
        screens = await eng._screens(db, w, 1000)
        return to_csv(
            ["Page", "Views", "People", "Average seconds there"],
            [(s.route, s.views, s.people, s.avg_seconds) for s in screens],
        )
    if what == "features":
        features = await eng._features(db, w, 1000)
        return to_csv(
            ["Feature", "Kind", "Uses", "People"],
            [(f.key, f.kind, f.uses, f.people) for f in features],
        )
    if what == "platforms":
        rows = (
            await db.execute(
                select(
                    E.platform,
                    E.form_factor,
                    E.app_version,
                    func.count(distinct(E.device_id)),
                    func.count(distinct(E.session_id)),
                )
                .where(w)
                .group_by(E.platform, E.form_factor, E.app_version)
                .order_by(func.count(distinct(E.session_id)).desc())
            )
        ).all()
        return to_csv(["App", "Device", "Version", "Devices", "Visits"], rows)
    if what == "visits":
        pages = func.count().filter(E.name == "screen_view")
        routes = func.string_agg(E.route, aggregate_order_by(literal(" > "), E.ts)).filter(
            E.name == "screen_view"
        )
        rows = (
            await db.execute(
                select(
                    func.min(E.ts),
                    func.extract("epoch", func.max(E.ts) - func.min(E.ts)),
                    minutes,
                    func.max(E.country),
                    func.max(E.city),
                    func.max(E.platform),
                    func.max(E.form_factor),
                    func.max(User.email),
                    pages,
                    routes,
                )
                .outerjoin(User, User.id == E.user_id)
                .where(w)
                .group_by(E.session_id)
                .order_by(func.min(E.ts).desc())
                .limit(MAX_ROWS)
            )
        ).all()
        return to_csv(
            ["Started (UTC)", "Length (seconds)", "Active seconds", "Country", "City", "App",
             "Device", "Signed in as", "Pages seen", "Pages"],
            [(r[0], int(r[1]), int(r[2]), *tuple(r)[3:9], (r[9] or "")[:2000]) for r in rows],
        )  # fmt: skip
    if what == "users":
        rows = (
            await db.execute(
                select(
                    User.email,
                    User.full_name,
                    User.country,
                    User.created_at,
                    func.count(distinct(E.session_id)),
                    minutes,
                    func.max(E.ts),
                )
                .join(E, E.user_id == User.id)
                .where(w)
                .group_by(User.id)
                .order_by(func.max(E.ts).desc())
                .limit(MAX_ROWS)
            )
        ).all()
        return to_csv(
            ["Email", "Name", "Country", "Signed up (UTC)", "Visits", "Active minutes",
             "Last seen (UTC)"],
            [(*tuple(r)[:5], int(r[5]) // 60, r[6]) for r in rows],
        )  # fmt: skip
    raise KeyError(what)
