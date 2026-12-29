"""Form memory: what is kept, what can never be kept, and what each outcome teaches."""

import uuid
from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import select, text
from sqlalchemy.exc import DBAPIError

from app.autoapply import formbook, outbox
from app.autoapply.adapters import FormField, FormSchema
from app.models import Application, FormTemplate, JobPosting, PostingForm
from tests.autoapply.conftest import apps, job, run, start, user_id

NOW = datetime(2026, 11, 2, 9, 0, tzinfo=UTC)


def schema(*own: FormField, phone_required: bool = False, ids: str = "a") -> FormSchema:
    return FormSchema(
        [
            FormField("name", "Full name"),
            FormField("email", "Email"),
            FormField("phone", "Phone", phone_required),
            FormField("resume", "CV", kind="file"),
            FormField("eeo_gender", "Gender", False, "choice", ["Male", "Female", "Decline"]),
            FormField(f"csrf_{ids}", "token", True),
            *own,
        ],
        ids,
    )


def shape(s: FormSchema) -> str:
    return formbook.signature(formbook.fields_from([(1, s)]))


async def posting(db, n: int = 1) -> JobPosting:
    p = JobPosting(
        canonical_key=f"k{n}-{uuid.uuid4()}",
        company=f"Acme {n}",
        title="PM",
        application_url=f"https://jobs.lever.co/acme/{n}",
    )
    db.add(p)
    await db.flush()
    return p


def test_the_shape_of_a_form_ignores_what_changes_from_load_to_load():
    base = schema(FormField("q_1", "Why Acme?"), ids="a")
    other = schema(FormField("q_999", "Why do you want this Designer role?"), ids="b")
    other.fields[4].options = ["decline", "Female", "Male"]
    other.fields.reverse()
    assert shape(base) == shape(other)
    assert shape(base) != shape(schema(phone_required=True)), "a box that becomes required"
    gone = schema()
    del gone.fields[4]
    assert shape(base) != shape(gone), "a box that goes away"
    consent = schema(FormField("c1", "I agree to the privacy policy", True, "declaration"))
    assert shape(base) != shape(consent), "a new consent"


async def test_only_structure_is_kept_and_an_answer_has_nowhere_to_go(db):
    p = await posting(db)
    s = schema(FormField("q_1", "What is your notice period?"))
    for f in s.fields:  # whatever a reader may leave on a field, it is not copied
        f.value = "Ada Okoye ada@example.com"  # type: ignore[attr-defined]
        f.answer = "two weeks"  # type: ignore[attr-defined]
    await formbook.remember(db, p, formbook.fields_from([(1, s)]), source="read", now=NOW)
    await db.commit()
    t = (await db.execute(select(FormTemplate))).scalar_one()
    f = (await db.execute(select(PostingForm))).scalar_one()
    kept = str([t.fields, f.questions, p.questions])
    assert "Ada" not in kept and "two weeks" not in kept and "notice period" in kept
    assert [q["name"] for q in f.questions] == ["q_1"], "the job's own question stays with the job"
    # and the database itself refuses anything but structure, whoever writes it
    for table, column in (("aa_form_templates", "fields"), ("aa_posting_forms", "questions")):
        for bad in (
            '[{"name": "email", "value": "ada@example.com"}]',
            '[{"name": "a"}, {"name": "b", "answer": "yes"}]',
            '[{"name": "a", "limits": {"max": "ada@example.com"}}]',
            '[{"name": "a", "limits": {"file": 1}}]',
            '["ada@example.com"]',
        ):
            with pytest.raises(DBAPIError):
                async with db.begin_nested():
                    await db.execute(
                        text(f"UPDATE {table} SET {column} = CAST(:v AS jsonb)"), {"v": bad}
                    )
        await db.execute(
            text(f"UPDATE {table} SET {column} = CAST(:v AS jsonb)"),
            {"v": '[{"name": "a", "limits": {"max": 100}}]'},
        )


async def test_a_changed_form_is_a_new_version_and_the_old_one_stays(db):
    a, b, c = await posting(db, 1), await posting(db, 2), await posting(db, 3)
    for p, s in ((a, schema()), (b, schema()), (c, schema(phone_required=True))):
        await formbook.remember(db, p, formbook.fields_from([(1, s)]), source="read", now=NOW)
    rows = (await db.execute(select(FormTemplate).order_by(FormTemplate.version))).scalars().all()
    assert [(r.version, r.seen, r.status) for r in rows] == [(1, 2, "trial"), (2, 1, "trial")]


async def test_a_version_becomes_trusted_and_repeated_refusals_stop_it(db):
    p = await posting(db)
    await formbook.remember(db, p, formbook.fields_from([(1, schema())]), source="read", now=NOW)
    t = (await db.execute(select(FormTemplate))).scalar_one()
    for n in range(formbook.TRUSTED_AFTER):
        assert t.status == "trial"
        await formbook.learn(db, p.id, "confirmed", now=NOW, seconds=30 + n)
    assert t.status == "trusted" and formbook.median_seconds(t) == 32
    # a person's own computer can say anything: it never stops a form for everyone
    for _ in range(20):
        await formbook.learn(db, p.id, "refused", now=NOW, ours=False)
    assert t.status == "trusted" and t.refused == 20
    for _ in range(formbook.SUSPENDED_AFTER):
        assert not await formbook.held(db, p.id)
        await formbook.learn(db, p.id, "refused", now=NOW)
    assert t.status == "suspended" and await formbook.held(db, p.id)
    await db.refresh(t)
    await formbook.switch(db, t, off=False, reason="", by=uuid.uuid4(), now=NOW)
    assert t.status == "trial" and not await formbook.held(db, p.id)


def test_what_a_failure_says_about_the_form():
    of = formbook.outcome_of
    assert of("ambiguous", "The employer did not answer.", False) == "unknown"
    assert of("rejected", "The form did not accept it: Phone is invalid", False) == "refused"
    assert of("rejected", "The form asks for a human check (CAPTCHA).", False) == "human_check"
    assert of("rejected", "The employer asks you to sign in to apply.", False) == "handed_over"
    assert of("unavailable", "The form took too long to load.", True) is None
    assert of("interrupted", "skip", False) is None


# ------------------------------------------------------------------ sending from the plan


async def _store(maker, *own: FormField, now=NOW) -> None:
    async with maker() as db:
        for p in (await db.execute(select(JobPosting))).scalars():
            fields = [
                FormField("name", "Full name"),
                FormField("email", "Email"),
                FormField("resume", "CV", kind="file"),
                *own,
            ]
            await formbook.remember(
                db, p, formbook.fields_from([(1, FormSchema(fields, "x"))]), source="read", now=now
            )
        await db.commit()


async def test_a_stored_form_is_planned_from_and_the_page_is_not_opened_just_to_read_it(
    ada, discovery_source, form, maker, outbox_adapters, clock
):
    discovery_source.postings = [job(1)]
    await start(ada)
    await run(ada)
    await _store(maker, FormField("notice_period", "Notice period", False), now=clock.now)

    async def never(url):
        raise AssertionError("the page was opened only to read it")

    form.read_form = never
    claim = await outbox.claim_next(maker, await user_id(maker), outbox_adapters, clock.now)
    assert await outbox.execute(maker, claim, outbox_adapters, clock.now) == "confirmed"
    assert form.calls == 1
    async with maker() as db:
        assert (await db.execute(select(FormTemplate.confirmed))).scalar_one() == 1


async def test_an_old_reading_is_not_trusted_and_a_page_read_once_is_kept(
    ada, discovery_source, form, maker, outbox_adapters, clock
):
    discovery_source.postings = [job(1)]
    await start(ada)
    await run(ada)
    await _store(maker, now=clock.now - timedelta(days=6))
    seen, real = [], form.read_form

    async def count(url):
        seen.append(url)
        return await real(url)

    form.read_form = count
    claim = await outbox.claim_next(maker, await user_id(maker), outbox_adapters, clock.now)
    assert await outbox.execute(maker, claim, outbox_adapters, clock.now) == "confirmed"
    assert len(seen) == 1
    async with maker() as db:
        assert (await db.execute(select(PostingForm.read_at))).scalar_one() == clock.now


async def test_no_lock_is_held_while_a_page_loads_and_work_taken_back_is_not_sent(
    ada, discovery_source, form, maker, outbox_adapters, clock
):
    discovery_source.postings = [job(1)]
    await start(ada)
    await run(ada)
    real = form.read_form

    async def slow(url):
        async with maker() as db:  # fails at once if execute() still holds the rows
            await db.execute(select(Application).with_for_update(nowait=True))
            held = await db.execute(text("SELECT id FROM aa_attempts FOR UPDATE NOWAIT"))
            assert held.first()
            # and meanwhile its lease ran out and the work was given back
            await db.execute(text("UPDATE aa_attempts SET state = 'cancelled'"))
            await db.commit()
        return await real(url)

    form.read_form = slow
    claim = await outbox.claim_next(maker, await user_id(maker), outbox_adapters, clock.now)
    assert await outbox.execute(maker, claim, outbox_adapters, clock.now) == "cancelled"
    assert form.calls == 0


async def test_a_pause_while_the_page_loads_still_stops_it(
    ada, discovery_source, form, maker, outbox_adapters, clock
):
    discovery_source.postings = [job(1)]
    await start(ada)
    await run(ada)
    real = form.read_form

    async def pause_meanwhile(url):
        await ada.post("/api/autoapply/campaign/pause")
        return await real(url)

    form.read_form = pause_meanwhile
    claim = await outbox.claim_next(maker, await user_id(maker), outbox_adapters, clock.now)
    assert await outbox.execute(maker, claim, outbox_adapters, clock.now) == "cancelled"
    assert form.calls == 0 and (await apps(ada))[0]["status"] == "queued"


async def test_a_stopped_form_waits_lets_others_past_and_is_handed_over_in_the_end(
    ada, discovery_source, form, maker, outbox_adapters, clock
):
    discovery_source.postings = [job(n, title="Senior Product Manager") for n in range(1, 13)] + [
        job(20, application_url="https://jobs.fixture.test/acme/20")
    ]
    await start(ada, daily_application_cap=20)
    await run(ada)
    await _store(maker, now=clock.now)
    async with maker() as db:  # every form but one is the stopped version
        ok = (
            await db.execute(select(JobPosting).where(JobPosting.application_url.like("%/acme/20")))
        ).scalar_one()
        await formbook.remember(
            db, ok, formbook.fields_from([(1, schema())]), source="read", now=clock.now
        )
        await db.execute(
            text("UPDATE aa_form_templates SET off = true, held_at = :t WHERE version = 1"),
            {"t": clock.now},
        )
        await db.commit()
    uid = await user_id(maker)
    claim = await outbox.claim_next(maker, uid, outbox_adapters, clock.now)
    assert claim is not None, "the ones that are held do not block the queue"
    assert await outbox.execute(maker, claim, outbox_adapters, clock.now) == "confirmed"
    assert await outbox.claim_next(maker, uid, outbox_adapters, clock.now) is None
    async with maker() as db:
        assert await formbook.hand_over_held(db, clock.now + timedelta(days=1)) == 0
        assert await formbook.hand_over_held(db, clock.now + timedelta(days=3)) == 12
    assert len(await apps(ada, "apply_yourself")) == 12


async def test_a_closed_job_closes_for_everyone(
    ada, discovery_source, form, maker, outbox_adapters, clock
):
    from app.autoapply.adapters import AdapterError

    discovery_source.postings = [job(1)]
    await start(ada)
    await run(ada)

    async def closed(url):
        raise AdapterError("rejected", "This job is no longer open.")

    form.read_form = closed
    claim = await outbox.claim_next(maker, await user_id(maker), outbox_adapters, clock.now)
    assert await outbox.execute(maker, claim, outbox_adapters, clock.now) == "cancelled"
    assert (await apps(ada))[0]["status"] == "expired"
    async with maker() as db:
        assert (await db.execute(select(JobPosting.expires_at))).scalar_one() == clock.now


async def test_a_page_that_changed_is_a_new_version_and_its_question_waits_once(
    ada, discovery_source, form, maker, outbox_adapters, clock, monkeypatch
):
    """The plan came from the stored form; the live page asks one more thing. Nothing is sent, the
    question is kept with the form, and the job waits quietly for the answer."""
    from app.autoapply import pipeline
    from app.autoapply.adapters import AdapterError
    from app.config import get_settings

    monkeypatch.setattr(pipeline, "fit_settings", lambda: get_settings().model_copy())
    discovery_source.postings = [job(1)]
    await start(ada)
    await run(ada)
    await _store(maker, now=clock.now)
    live = FormSchema(
        [
            FormField("name", "Full name"),
            FormField("email", "Email"),
            FormField("resume", "CV", kind="file"),
            FormField("visa", "Which visa do you hold?"),
        ],
        "live",
    )

    async def submit(url, *, values, progress, ask, **kw):
        form.calls += 1
        await progress.saw(1, live)
        need = {"kind": "answer", "field": "visa", "question": "Which visa do you hold?"}
        assert not await ask([need])
        raise AdapterError("needs_input", "asked", need=[need])

    form.submit = submit
    claim = await outbox.claim_next(maker, await user_id(maker), outbox_adapters, clock.now)
    assert await outbox.execute(maker, claim, outbox_adapters, clock.now) == "cancelled"
    (a,) = await apps(ada)
    assert a["status"] == "needs_answer"
    async with maker() as db:
        p = (await db.execute(select(JobPosting))).scalar_one()
        assert any(q["field"] == "visa" for q in p.questions), "the next person is asked in time"
        assert (await db.execute(select(PostingForm.source))).scalar_one() == "sent"


# ---------------------------------------------------------------------------- the back office


@pytest.fixture
async def boss(new_client, staff_sign_in, settings):
    settings.admin_emails = "boss@example.com"
    async with new_client() as c:
        await staff_sign_in(c, "boss@example.com")
        yield c


async def test_staff_see_how_each_form_does_and_can_stop_one_version(
    ada, discovery_source, maker, outbox_adapters, clock, boss
):
    discovery_source.postings = [job(1)]
    await start(ada)
    await run(ada)
    await _store(maker, now=clock.now)
    assert (await ada.get("/api/admin/autoapply/forms")).status_code in (401, 403)
    staff = boss
    got = (await staff.get("/api/admin/autoapply/forms")).json()
    assert got["read_ahead"] == 1 and got["systems"][0]["seen"] == 1
    (row,) = got["forms"]
    assert (row["status"], row["off"], row["seen"], row["confirmed"]) == ("trial", False, 1, 0)
    assert "ada" not in str(got).lower()
    url = f"/api/admin/autoapply/forms/{row['id']}"
    r = await staff.put(url, json={"off": True, "reason": "The form moved"})
    assert r.status_code == 200 and r.json()["off"]
    uid = await user_id(maker)
    assert await outbox.claim_next(maker, uid, outbox_adapters, clock.now) is None
    (row,) = (await staff.get("/api/admin/autoapply/forms")).json()["forms"]
    assert row["waiting"] == 1 and row["reason"] == "The form moved"
    async with maker() as db:
        kinds = (await db.execute(text("SELECT kind FROM events"))).scalars().all()
    assert "admin.form_switch" in kinds
    await staff.put(url, json={"off": False})
    assert await outbox.claim_next(maker, uid, outbox_adapters, clock.now) is not None
    assert (await staff.put(f"{url[:-3]}000", json={"off": True})).status_code == 404


async def test_a_page_that_names_its_boxes_another_way_still_gets_the_planned_answers(
    ada, discovery_source, form, maker, outbox_adapters, clock
):
    q = {"field": "np", "label": "What is your notice period?", "required": True}
    discovery_source.postings = [job(1, questions=[q])]
    await start(ada)
    await ada.put(
        "/api/autoapply/answers/np",
        json={"question": q["label"], "value": "A month", "reusable": True},
    )
    await run(ada)
    twice = [FormField("a", "When?", False), FormField("b", "When?", False)]
    await _store(maker, FormField("np", q["label"], True), *twice, now=clock.now)
    real, got = form.submit, {}

    async def submit(url, *, ask, **kw):
        got.update(await ask([{"field": "x7", "question": "What is your  notice period?"}]))
        return await real(url, ask=ask, **kw)

    form.submit = submit
    claim = await outbox.claim_next(maker, await user_id(maker), outbox_adapters, clock.now)
    assert await outbox.execute(maker, claim, outbox_adapters, clock.now) == "confirmed"
    assert got == {"x7": "A month"}
