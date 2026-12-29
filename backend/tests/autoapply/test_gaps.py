"""The questions that stop applications: asked once, for every job, and quietly."""

from datetime import timedelta

import pytest
from sqlalchemy import select, text

from app.autoapply import gaps, pipeline
from app.config import get_settings
from app.models import Application, CandidateAnswer, JobPosting
from tests.autoapply.conftest import FACTS, apps, job, run, start, user_id

VISA = {"field": "visa", "label": "Which visa do you hold?", "required": True}
NOTICE = {"field": "np", "label": "What is your notice period?", "required": True}
START = {"field": "q9", "label": "How soon can you start?", "required": True}
AGILE = {
    "field": "ag",
    "label": "Which way of working suits you?",
    "kind": "choice",
    "options": ["Office", "Home"],
    "required": True,
}


@pytest.fixture(autouse=True)
def hands_off(monkeypatch, cv_llm):
    """The usual mode: no approval for each job. And a model that knows nothing."""
    monkeypatch.setattr(pipeline, "fit_settings", lambda: get_settings().model_copy())
    cv_llm.json_reply = "{}"


async def waiting(ada, discovery_source, *questions):
    discovery_source.postings = [job(n, questions=q) for n, q in enumerate(questions, 1)]
    await start(ada, daily_application_cap=50)
    await run(ada)
    return (await ada.get("/api/autoapply/gaps")).json()


async def test_jobs_wait_and_the_question_that_frees_most_comes_first(ada, discovery_source):
    got = await waiting(
        ada, discovery_source, [VISA], [NOTICE], [START], [NOTICE, VISA], [{**AGILE}, VISA]
    )
    assert {a["status"] for a in await apps(ada)} == {"needs_answer"}
    asked = [(q["question"], q["jobs"], q["unlocks"], q["control"]) for q in got["questions"]]
    assert asked[0][1:] == (3, 2, "text"), "the same question in two wordings is one question"
    assert asked[1] == ("Which visa do you hold?", 3, 2, "text"), "with the one before it"
    assert asked[2] == ("Which way of working suits you?", 1, 1, "choice")
    assert (got["unlocks"], got["waiting"], got["more"]) == (5, 5, 0)
    # quiet: it is not among the things that need them, and nothing changed about the dashboard
    d = (await ada.get("/api/autoapply/dashboard")).json()
    assert d["needs_input"] == [] and d["primary"]["kind"] != "answer"


async def test_answers_in_one_go_put_every_job_they_free_back_in_the_queue(
    ada, discovery_source, maker, form, tick
):
    got = await waiting(ada, discovery_source, [VISA], [NOTICE], [START], [{**AGILE}, VISA])
    by = {q["question"]: q["key"] for q in got["questions"]}
    notice = next(k for q, k in by.items() if "notice" in q or "start" in q)
    r = await ada.post(
        "/api/autoapply/gaps",
        json={
            "answers": [
                {"key": notice, "value": "Two weeks"},
                {"key": by["Which visa do you hold?"], "value": "None yet"},
            ]
        },
    )
    assert r.status_code == 200, r.text
    assert (r.json()["saved"], r.json()["queued"]) == (2, 3)
    assert [q["question"] for q in r.json()["gaps"]["questions"]] == [AGILE["label"]]
    assert sorted(a["status"] for a in await apps(ada)) == ["needs_answer", *["queued"] * 3]
    # a new job that asks the same needs nobody
    discovery_source.postings = [job(9, questions=[{**START, "field": "other_name"}, VISA])]
    async with maker() as db:
        await db.execute(text("DELETE FROM aa_discovery_runs"))
        await db.commit()
    await run(ada)
    assert len(await apps(ada, "queued")) == 4
    await tick()
    sent = [s["values"] for s in form.submitted.values()]
    assert any(v.get("other_name") == "Two weeks" and v.get("visa") == "None yet" for v in sent)


async def test_a_waiting_job_is_left_alone_until_there_is_an_answer(
    ada, discovery_source, tick, clock, maker, cv_llm
):
    await waiting(ada, discovery_source, [VISA])
    calls = cv_llm.calls if hasattr(cv_llm, "calls") else None
    async with maker() as db:
        before = (await db.execute(select(Application.updated_at))).scalar_one()
    for _ in range(3):
        clock.now += timedelta(minutes=40)
        await tick()
    async with maker() as db:
        a = (await db.execute(select(Application))).scalar_one()
        n = (await db.execute(text("SELECT count(*) FROM aa_attempts"))).scalar_one()
    assert a.status == "needs_answer" and a.updated_at == before and n == 0
    if calls is not None:
        assert cv_llm.calls == calls


async def test_a_waiting_job_stops_waiting_when_it_closes(
    ada, discovery_source, tick, clock, maker
):
    await waiting(ada, discovery_source, [VISA])
    async with maker() as db:
        p = (await db.execute(select(JobPosting))).scalar_one()
        p.expires_at = clock.now + timedelta(minutes=5)
        await db.commit()
    clock.now += timedelta(minutes=10)
    assert (await ada.get("/api/autoapply/gaps")).json()["waiting"] == 0
    await tick()
    assert (await apps(ada))[0]["status"] == "expired"


async def test_an_answer_must_fit_the_question(ada, discovery_source, maker):
    got = await waiting(ada, discovery_source, [AGILE])
    key = got["questions"][0]["key"]
    r = await ada.post("/api/autoapply/gaps", json={"answers": [{"key": key, "value": "Moon"}]})
    assert r.status_code == 422
    async with maker() as db:
        assert (await db.execute(select(CandidateAnswer))).first() is None
    r = await ada.post("/api/autoapply/gaps", json={"answers": [{"key": "gone", "value": "x"}]})
    assert r.json()["saved"] == 0, "a question that is no longer open is passed over"


async def test_every_waiting_question_can_be_answered_in_one_go(ada, discovery_source):
    names = "Go Rust Java Ruby Scala Perl Swift Kotlin Elixir Haskell Erlang Clojure Dart Julia"
    names += " Lua Fortran Cobol Ada Prolog Lisp Zig Nim Crystal Ocaml"
    asked = [
        {"field": f"f{n}", "label": f"Which {x} project are you proudest of?", "required": True}
        for n, x in enumerate(names.split())
    ]
    got = await waiting(ada, discovery_source, asked)
    assert len(got["questions"]) == 24
    answers = [{"key": q["key"], "value": "My own"} for q in got["questions"]]
    r = await ada.post("/api/autoapply/gaps", json={"answers": answers})
    assert r.status_code == 200, r.text
    assert (r.json()["saved"], r.json()["queued"], r.json()["gaps"]["questions"]) == (24, 1, [])


async def test_one_answer_that_does_not_fit_does_not_lose_the_others(ada, discovery_source):
    got = await waiting(ada, discovery_source, [AGILE], [VISA])
    given = {AGILE["label"]: "Moon", VISA["label"]: "None yet"}
    answers = [{"key": q["key"], "value": given[q["question"]]} for q in got["questions"]]
    r = await ada.post("/api/autoapply/gaps", json={"answers": answers})
    assert (r.json()["saved"], r.json()["queued"]) == (1, 1)
    assert [q["question"] for q in r.json()["gaps"]["questions"]] == [AGILE["label"]], "asked again"


async def test_a_statement_is_ticked_only_when_they_say_yes_and_no_ends_the_job(
    ada, discovery_source
):
    truth = {
        "field": "lic",
        "label": "I hold a valid driving licence",
        "kind": "declaration",
        "required": True,
    }
    got = await waiting(ada, discovery_source, [truth], [VISA])
    q = next(q for q in got["questions"] if "licence" in q["question"])
    assert q["control"] == "yesno"
    await ada.post("/api/autoapply/gaps", json={"answers": [{"key": q["key"], "value": "No"}]})
    skipped = (await apps(ada, "skipped"))[0]
    assert skipped["skip_reason"] == "You said no to something this form needs: " + truth["label"]
    assert len(await apps(ada, "needs_answer")) == 1


async def test_a_question_about_the_right_to_work_is_never_left_to_a_model(
    ada, discovery_source, cv_llm
):
    cv_llm.json_reply = (
        '{"answers": [{"field": "auth", "value": "Yes", "confident": true},'
        ' {"field": "np", "value": "Two weeks", "confident": true}]}'
    )
    auth = {
        "field": "auth",
        "label": "Are you legally authorized to work in Canada?",
        "kind": "choice",
        "options": ["Yes", "No"],
        "required": True,
    }
    got = await waiting(ada, discovery_source, [auth, NOTICE])
    # nor is a notice period: only they know it, so what the model said of it is not used either
    assert {q["question"] for q in got["questions"]} == {auth["label"], NOTICE["label"]}


def test_only_the_same_question_shares_an_answer():
    def key(label, kind="text", options=(), region="Nigeria"):
        return gaps.same_question(label, kind, options, region)

    assert key("What is your notice period?") == key("How soon can you start?")
    assert key("Expected salary") != key("What is your notice period?")
    # somebody else's details, a skill, another country, the other way round: their own question
    assert key("Your LinkedIn")[0] != key("Reference's LinkedIn")[0]
    java = "How many years of experience with Java?"
    assert key(java) != key("How many years of experience with Go?")
    assert key("Do you need visa sponsorship?") != key("Authorized to work without sponsorship?")
    here, there = (key("Do you need sponsorship?", region=r) for r in ("Lagos, Nigeria", "Canada"))
    assert here != there and here[1] == "nigeria"
    assert key("Do you need sponsorship for Canada?", region="Kenya")[1] == ""
    assert key("Valid licence?", "declaration") != key("Valid licence?")


def test_choices_that_differ_between_forms_never_get_a_wrong_answer():
    known = {}
    label, a, b = "How do you like to work?", ["Office", "Home"], ["On site", "Remote"]
    k, _ = gaps.same_question(label, "choice", tuple(a), "")
    known[gaps._saved_as(k)] = {"value": "Home", "source": "saved answer"}
    assert gaps.own_answer(label, "choice", a, None, known)["value"] == "Home"
    assert gaps.own_answer(label, "choice", b, None, known) is None
    known[gaps._saved_as(k, tuple(b))] = {"value": "Remote", "source": "saved answer"}
    assert gaps.own_answer(label, "choice", b, None, known)["value"] == "Remote"
    assert gaps.own_answer(label, "choice", a, None, known)["value"] == "Home"


async def test_repaired_jobs_show_as_gaps_and_are_checked_again_once_their_form_is_read(
    ada, discovery_source, maker, tick, clock
):
    """What the migration leaves: the questions by their words only, marked as not read yet."""
    discovery_source.postings = [job(1)]
    await start(ada)
    await run(ada)
    async with maker() as db:
        a = (await db.execute(select(Application))).scalar_one()
        a.status = "needs_answer"
        a.needs_input = [
            {"kind": "answer", "field": "asked_1", "question": VISA["label"], "unread": True}
        ]
        await db.commit()
    got = (await ada.get("/api/autoapply/gaps")).json()
    assert got["questions"][0]["question"] == VISA["label"]
    await tick()
    assert (await apps(ada))[0]["status"] == "needs_answer"
    async with maker() as db:
        p = (await db.execute(select(JobPosting))).scalar_one()
        p.questions = [{**AGILE}]
        await db.commit()
    await tick()
    (a,) = await apps(ada)
    assert a["status"] == "needs_answer" and a["needs_input"][0]["options"] == ["Office", "Home"]


async def test_an_answer_reaches_a_form_that_only_asks_on_its_page(
    ada, discovery_source, maker, form, clock
):
    """The question came up while filling in. Once answered, the job goes and the page gets it."""
    from app.autoapply import answers

    uid = None
    discovery_source.postings = [job(1)]
    await start(ada)
    await run(ada)
    uid = await user_id(maker)
    async with maker() as db:
        a = (await db.execute(select(Application))).scalar_one()
        gaps.wait(a, [{"kind": "answer", "field": "v2", "question": VISA["label"]}], live=True)
        await db.commit()
    got = (await ada.get("/api/autoapply/gaps")).json()["questions"][0]
    r = await ada.post(
        "/api/autoapply/gaps", json={"answers": [{"key": got["key"], "value": "Student"}]}
    )
    assert r.json()["queued"] == 1 and (await apps(ada))[0]["status"] == "queued"
    async with maker() as db:
        known, _ = await answers.on_file(db, uid, clock.now)
    asked = [{"field": "x7", "question": VISA["label"]}]
    found, left = gaps.on_file(asked, facts=FACTS, known=known, region="Nigeria")
    assert found["x7"]["value"] == "Student" and not left


async def test_nobody_sees_or_answers_for_somebody_else(ada, discovery_source, new_client, sign_in):
    got = await waiting(ada, discovery_source, [VISA])
    async with new_client() as other:
        assert (await other.get("/api/autoapply/gaps")).status_code == 401
        await sign_in(other, "eve@example.com")
        assert (await other.get("/api/autoapply/gaps")).json()["questions"] == []
        r = await other.post(
            "/api/autoapply/gaps",
            json={"answers": [{"key": got["questions"][0]["key"], "value": "x"}]},
        )
        assert r.status_code == 409


async def test_the_repair_turns_old_skips_for_a_question_into_waiting(
    ada, discovery_source, maker, clock
):
    import importlib.util
    from pathlib import Path

    path = Path(__file__).parents[2] / "alembic/versions/0067_formbook.py"
    spec = importlib.util.spec_from_file_location("m0067", path)
    m = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(m)
    discovery_source.postings = [job(n) for n in range(1, 5)]
    await start(ada)
    await run(ada)
    old = "The form asks something your profile cannot answer: " + VISA["label"]
    async with maker() as db:
        rows = (await db.execute(select(Application))).scalars().all()
        for a in rows:
            a.status, a.skip_reason = "skipped", old
        rows[1].skip_reason = "You skipped this role."
        (await db.get(JobPosting, rows[2].posting_id)).expires_at = clock.now - timedelta(days=900)
        waits, others = rows[0].id, {r.id for r in rows[1:3]}
        await db.commit()
        await db.execute(text(m.REPAIR), {"skipped": m.SKIPPED_FOR})
        await db.commit()
    async with maker() as db:
        got = {a.id: a for a in (await db.execute(select(Application))).scalars()}
    assert got[waits].status == "needs_answer"
    assert got[waits].needs_input[0]["question"] == VISA["label"]
    assert {got[i].status for i in others} == {"skipped"}
    listed = (await ada.get("/api/autoapply/gaps")).json()
    assert listed["questions"][0]["question"] == VISA["label"]
