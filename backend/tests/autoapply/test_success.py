"""What makes an application count: sent on the employer's own site, answered truthfully for the
country it asks about, and proven, by the page or by the employer's own email."""

import pytest
from sqlalchemy import select

from app.autoapply import answers, ats
from app.autoapply.adapters import AdapterError, FormReceipt, InboundMessage, PagePicture
from app.models import AttemptPage, SubmissionAttempt

from .conftest import FACTS, PROFILE, apps, connect_mailbox, job, run, start

BOARD = dict(
    source="arbeitnow",
    source_url="https://www.arbeitnow.com/jobs/acme-pm",
    application_url="https://www.arbeitnow.com/jobs/acme-pm",
    requisition_id=None,
)


@pytest.fixture
def any_site(form, monkeypatch):
    monkeypatch.setattr(form, "supports", lambda u: not ats.is_board(u))


async def test_a_board_advert_is_applied_to_on_the_employers_own_site(
    ada, discovery_source, form, tick, any_site
):
    discovery_source.postings = [job(1), job(2, **BOARD, company="Acme Inc.")]
    await start(ada)
    await run(ada)
    items = {a["posting"]["source"]: a for a in await apps(ada)}
    assert items["arbeitnow"]["status"] == "skipped"
    assert "employer's own site" in items["arbeitnow"]["skip_reason"]
    await tick()
    assert len(form.submitted) == 1  # once, not once per advert


async def test_a_board_advert_with_no_employer_link_waits_for_the_person(
    ada, discovery_source, form, tick, any_site
):
    discovery_source.postings = [job(2, **BOARD)]
    await start(ada)
    await run(ada)
    await tick()
    (a,) = await apps(ada)
    assert a["status"] == "apply_yourself" and not form.submitted


async def _unclear(ada, discovery_source, form, tick, monkeypatch):
    async def submit(*_a, **_k):
        err = AdapterError("ambiguous", "The form did not show a confirmation in time.")
        err.page = PagePicture("https://x.test", "Hold on", b"\xff\xd8pic")
        raise err

    monkeypatch.setattr(form, "submit", submit)
    discovery_source.postings = [job(1)]
    await start(ada)
    await connect_mailbox(ada, email=False)
    await run(ada)
    await tick()
    (a,) = await apps(ada)
    assert a["status"] == "confirmation_pending"
    return a


async def test_the_page_after_sending_is_kept_for_its_owner_only(
    ada, discovery_source, form, tick, maker, new_client, sign_in, monkeypatch
):
    a = await _unclear(ada, discovery_source, form, tick, monkeypatch)
    url = f"/api/autoapply/applications/{a['id']}"
    assert (await ada.get(url)).json()["page_picture"] is True
    r = await ada.get(f"{url}/page.jpg")
    assert r.status_code == 200 and r.content == b"\xff\xd8pic"
    async with new_client() as other:
        await sign_in(other, "bob@example.com")
        assert (await other.get(f"{url}/page.jpg")).status_code == 404
    async with maker() as db:
        assert (await db.execute(select(AttemptPage.text))).scalar_one() == "Hold on"


async def test_the_employers_own_email_settles_an_unclear_one(
    ada, discovery_source, form, mailbox, tick, clock, maker, monkeypatch
):
    a = await _unclear(ada, discovery_source, form, tick, monkeypatch)
    mailbox.inbox.append(
        InboundMessage(
            provider_id="m1",
            thread_id="t1",
            message_id="m1@x",
            from_addr="Acme <no-reply@us.greenhouse-mail.io>",
            subject="Thank you for applying to Acme",
            snippet="We received your application for Senior Product Manager.",
            received_at=clock.now,
        )
    )
    await tick()
    d = (await ada.get(f"/api/autoapply/applications/{a['id']}")).json()
    assert d["status"] == "submitted" and d["needs_input"] == []
    assert d["proof"]["level"] == "employer_email"
    async with maker() as db:
        assert (await db.execute(select(SubmissionAttempt.state))).scalars().all() == ["confirmed"]


async def test_a_page_that_says_thank_you_is_kept_too(
    ada, discovery_source, form, tick, monkeypatch
):
    async def submit(*_a, **_k):
        return FormReceipt("r1", "Thank you for applying", page=PagePicture("u", "t", b"\xff\xd8"))

    monkeypatch.setattr(form, "submit", submit)
    discovery_source.postings = [job(1)]
    await start(ada)
    await run(ada)
    await tick()
    (a,) = await apps(ada, "submitted")
    assert (await ada.get(f"/api/autoapply/applications/{a['id']}")).json()["page_picture"]


@pytest.mark.parametrize(
    ("question", "region", "mine", "said"),
    [
        ("Are you legally authorized to work in the United States?", "Remote", "Nigeria", "No"),
        ("Are you authorized to work in the U.S.?", None, "Nigeria, United States", "Yes"),
        ("Will you require visa sponsorship to work in the UK?", None, "Nigeria", "Yes"),
        ("Will you require visa sponsorship to work in the UK?", None, "UK", "No"),
        ("Do you now or in future need sponsorship?", "Lagos, Nigeria", "Nigeria", "No"),
        ("Are you authorized to work in Germany?", None, "EU", "Yes"),
        ("Are you authorized to work in the UK?", None, "EU", "No"),
        ("Do you need sponsorship?", "Worldwide", "Nigeria", None),
        ("Are you authorized to work in Canada?", None, "", None),
        ("Why do you want to work in Canada?", None, "Nigeria", None),
    ],
)
def test_the_right_to_work_is_answered_for_the_country_asked_about(question, region, mine, said):
    from app.autoapply import planner
    from app.autoapply.meaning import Question, understand

    q = Question(question, "choice", ("Yes", "No"))
    own = planner.Person(known={"work_countries": {"value": mine, "source": "saved answer"}})
    assert planner.answer(q, understand(q), own, {"region": region}).value == (said or "")


async def test_the_basics_are_asked_before_it_can_start(ada, settings):
    settings.autoapply_require_basics = True
    await ada.put("/api/autoapply/profile", json=PROFILE)
    await ada.put("/api/autoapply/facts", json={"data": FACTS, "verified": True})
    on = {"policy_version": "2026-12", "accept": True}
    r = await ada.post("/api/autoapply/campaign/enable", json=on)
    assert r.status_code == 422
    said = r.json()["error"]["message"] if "error" in r.json() else str(r.json())
    assert "countries you can work in" in said and "salary" in said
    assert "LinkedIn" not in said  # it is in the CV
    assert any(
        "salary" in p for p in (await ada.get("/api/autoapply/authorization")).json()["problems"]
    )
    for f, v in (("work_countries", "Nigeria"), ("notice_period", "Two weeks"),
                 ("salary_expectation", "60,000 USD a year")):  # fmt: skip
        r = await ada.put(
            f"/api/autoapply/answers/{f}", json={"question": f, "value": v, "reusable": True}
        )
        assert r.status_code == 200, r.text
    assert (await ada.post("/api/autoapply/campaign/enable", json=on)).status_code == 201
    assert (await ada.get("/api/autoapply/dashboard")).json()["missing_answers"] == []


async def test_none_is_an_answer_but_is_never_typed_into_a_form(ada, maker, clock):
    from .conftest import user_id

    facts = {**FACTS, "links": []}
    await ada.put("/api/autoapply/facts", json={"data": facts, "verified": True})
    uid = await user_id(maker)
    async with maker() as db:
        assert "linkedin" in await answers.missing_basics(db, uid, clock.now)
    body = {"question": "LinkedIn", "value": "None", "reusable": True}
    assert (await ada.put("/api/autoapply/answers/linkedin", json=body)).status_code == 200
    async with maker() as db:
        assert "linkedin" not in await answers.missing_basics(db, uid, clock.now)
        known, _ = await answers.on_file(db, uid, clock.now)
        assert "linkedin" not in known
