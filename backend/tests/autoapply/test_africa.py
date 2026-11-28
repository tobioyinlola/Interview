"""Africa on both sides: jobs from African companies' own boards and matching that knows Lagos is in
Nigeria; startups in Nigeria, Kenya, Ghana and South Africa can be written to like the US, EU and UK,
with the same rules and a data line in the footer."""

from datetime import UTC, datetime

from sqlalchemy import select

from app.autoapply import matching, registry
from app.hunt import policy
from app.models import JobSource

NOW = datetime(2026, 11, 28, tzinfo=UTC)


def test_african_countries_are_one_region_that_can_be_written_to():
    for c in ("Nigeria", "Kenya", "Ghana", "South Africa", "Egypt", "Rwanda"):
        assert policy.classify_region(c) == "africa", c
    assert "africa" in policy.REGIONS
    assert policy.may_write_to("africa", "founders@paystack.com", "paystack.com") is None
    assert policy.may_write_to("africa", "ade@gmail.com", "paystack.com")  # never personal mail
    foot = policy.footer("africa", "Ada Obi", "", "https://paystack.com/about")
    assert "no thanks" in foot and "delete" in foot


def test_lagos_and_nairobi_are_placed_in_their_countries_and_in_africa():
    assert "nigeria" in matching._named("Lagos, Nigeria")
    assert "nigeria" in matching._named("Lagos ng")  # how SmartRecruiters writes it
    assert "kenya" in matching._named("Nairobi")
    assert matching._covers({"nigeria"}, "Africa")
    assert matching._covers({"africa"}, "Nigeria")
    assert not matching._covers({"kenya"}, "Nigeria")


async def test_african_company_boards_are_registered_for_everyone(maker, settings):
    settings.autoapply_africa_boards = True
    async with maker() as db:
        added = await registry.seed(db, settings, NOW)
        await db.commit()
        rows = (
            await db.execute(
                select(JobSource.kind, JobSource.board).where(JobSource.origin == "africa")
            )
        ).all()
    assert added >= len(registry.AFRICA_BOARDS)
    assert ("greenhouse", "moniepoint") in rows and ("workable", "renmoney") in rows
    async with maker() as db:
        assert await registry.seed(db, settings, NOW) == 0  # registered once
