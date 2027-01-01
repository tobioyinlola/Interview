"""The open jobs the website shows someone who has not signed up: real adverts that are open now."""

import time
from collections import defaultdict
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta

from fastapi import APIRouter, Depends, Query, Request
from pydantic import BaseModel
from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.autoapply import matching
from app.autoapply.postings import GLOBAL_REGION
from app.db import get_db
from app.hunt.template import clean_public
from app.models import JobPosting
from app.routers.autoapply import get_now

router = APIRouter(prefix="/api/open-jobs", tags=["open-jobs"])

CACHE_SECONDS = 600
MAX_ANSWERS = 500
SHOWN = 8
# An employer's own careers board, and job sites with the name to credit them by. The other feeds
# ask for more than a name where their adverts are shown, so their jobs are not used here.
EMPLOYERS = (
    "ashby", "greenhouse", "lever", "recruitee", "smartrecruiters", "workable",
)  # fmt: skip
CREDIT = {"myjobmag": "MyJobMag"}


class OpenJob(BaseModel):
    title: str
    company: str
    place: str | None
    arrangement: str | None
    days: int | None  # since it was posted
    via: str | None  # the job site it was found on, when that is not the employer's own


class OpenJobsOut(BaseModel):
    open: int  # every one that is open now
    today: int  # found in the last day
    found: int  # open, and fitting what was asked
    jobs: list[OpenJob]


@dataclass
class _Row:
    title: str
    company: str
    region: str | None
    arrangement: str | None
    posted: datetime
    found: datetime
    source: str


class _Shelf:
    """The open jobs, read from the database at most every ten minutes, with the answers already
    worked out from them: a popular page must not cost a table scan a visit."""

    def __init__(self, rows: list[_Row], now: datetime) -> None:
        self.rows = rows  # newest first
        self.now = now
        self.today = sum(1 for r in rows if r.found > now - timedelta(days=1))
        self.until = time.monotonic() + CACHE_SECONDS
        self.answers: dict[tuple[str, str], OpenJobsOut] = {}
        self.by_word: dict[str, set[int]] = defaultdict(set)
        for i, r in enumerate(rows):
            for w in matching.words(r.title):
                self.by_word[w].add(i)
        self.places: dict[str, int] = {}  # region|country -> how well it fits

    def _fits_place(self, region: str | None, country: str) -> int:
        """2 when the advert names the country, 1 when it is open to everyone, else 0."""
        if not region:
            return 0
        key = f"{region}|{country}"
        if key not in self.places:
            have = matching._named(region)
            if country.lower() in have:
                fit = 2
            elif any(g in region.lower() for g in GLOBAL_REGION):
                fit = 1
            else:
                fit = 1 if have and matching._covers(have, country) else 0
            self.places[key] = fit
        return self.places[key]

    def ask(self, role: str, country: str) -> OpenJobsOut:
        want = matching.words(role)
        if role and not want:
            picked: list[int] = []
        elif want:
            shared = set.intersection(*(self.by_word.get(w, set()) for w in want))
            picked = [
                i
                for i in sorted(shared)
                if matching.role_fit(self.rows[i].title, role)[0] == matching.PASS
            ]
        else:
            picked = list(range(len(self.rows)))
        if country:
            fits = {i: self._fits_place(self.rows[i].region, country) for i in picked}
            picked = sorted((i for i in picked if fits[i]), key=lambda i: (-fits[i], i))
        jobs, companies = [], set()
        for i in picked:
            r = self.rows[i]
            if r.company.lower() in companies or len(r.title) > 60:
                continue
            companies.add(r.company.lower())
            jobs.append(self._job(r))
            if len(jobs) == SHOWN:
                break
        return OpenJobsOut(open=len(self.rows), today=self.today, found=len(picked), jobs=jobs)

    def _job(self, r: _Row) -> OpenJob:
        return OpenJob(
            title=clean_public(r.title, 80),
            company=clean_public(r.company, 60),
            place=clean_public(r.region, 60) if r.region else None,
            arrangement=r.arrangement,
            days=max(0, (self.now - r.posted).days),
            via=CREDIT.get(r.source),
        )


async def _shelf(request: Request, db: AsyncSession, now: datetime) -> _Shelf:
    shelf: _Shelf | None = getattr(request.app.state, "open_jobs_shelf", None)
    if shelf is None or shelf.until < time.monotonic():
        now = now.astimezone(UTC)
        found = await db.execute(
            select(
                JobPosting.title,
                JobPosting.company,
                JobPosting.region,
                JobPosting.arrangement,
                JobPosting.posted_at,
                JobPosting.created_at,
                JobPosting.source,
            ).where(
                JobPosting.source.in_((*EMPLOYERS, *CREDIT)),
                JobPosting.last_seen_at > now - timedelta(days=3),  # still on the site it came from
                or_(JobPosting.expires_at.is_(None), JobPosting.expires_at > now),
            )
        )
        rows = [
            _Row(
                title=t,
                company=c,
                region=region,
                arrangement=a,
                posted=posted or created,
                found=created,
                source=source,
            )
            for t, c, region, a, posted, created, source in found
        ]
        rows.sort(key=lambda r: r.posted, reverse=True)
        shelf = _Shelf(rows, now)
        request.app.state.open_jobs_shelf = shelf
    return shelf


@router.get("")
async def open_jobs(
    request: Request,
    role: str = Query("", max_length=80),
    country: str = Query("", max_length=60),
    db: AsyncSession = Depends(get_db),  # noqa: B008
    now: datetime = Depends(get_now),  # noqa: B008
) -> OpenJobsOut:
    """A few open jobs for a role and a country, for someone who has not signed up. What employers
    publish themselves: the job, who is hiring and where."""
    shelf = await _shelf(request, db, now)
    key = (" ".join(role.lower().split()), " ".join(country.split()))
    if key not in shelf.answers:
        if len(shelf.answers) >= MAX_ANSWERS:
            shelf.answers.clear()
        shelf.answers[key] = shelf.ask(*key)
    return shelf.answers[key]
