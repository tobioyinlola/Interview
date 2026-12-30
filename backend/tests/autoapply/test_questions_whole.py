"""A question from an employer is put to the person whole: every choice, how many may be picked,
the employer's note, the question it leans on, and the job it is for."""

import pytest
from sqlalchemy import select

from app.autoapply import formbook, gaps
from app.autoapply.readahead import greenhouse_form, how_many
from app.models import CandidateAnswer, JobPosting
from tests.autoapply.test_gaps import hands_off, waiting  # noqa: F401

FACTORS = ["Career Growth", "Remote Work", "Leadership", "Benefits"]
JOB = {
    "questions": [
        {
            "label": "Do you need a visa to work here?",
            "required": True,
            "description": None,
            "fields": [
                {
                    "name": "question_1",
                    "type": "multi_value_single_select",
                    "values": [{"label": "Yes"}, {"label": "No"}],
                }
            ],
        },
        {
            "label": "What matters most to you in a job?",
            "required": True,
            "description": "<p>Select your top 3.</p>",
            "fields": [
                {
                    "name": "question_2[]",
                    "type": "multi_value_multi_select",
                    "values": [{"label": o} for o in FACTORS],
                }
            ],
        },
        {
            "label": 'If "yes" to the previous question, what is your current permit?',
            "required": True,
            "description": '<p>If "no", list "N/A".</p>',
            "fields": [{"name": "question_3", "type": "textarea", "values": []}],
        },
    ]
}


def form_questions():
    return formbook.as_questions(formbook.fields_from([(1, greenhouse_form(JOB))]))


async def test_a_published_form_reaches_the_person_whole(ada, discovery_source, maker):
    got = await waiting(ada, discovery_source, form_questions())
    by = {q["question"]: q for q in got["questions"]}
    top = by["What matters most to you in a job?"]
    assert top["options"] == FACTORS and top["note"] == "Select your top 3."
    assert (top["multi"], top["pick_min"], top["pick_max"]) == (True, 3, 3)
    then = by['If "yes" to the previous question, what is your current permit?']
    assert then["note"] == 'If "no", list "N/A".' and then["may_not_apply"]
    assert [q["question"] for q in then["after"]] == ["Do you need a visa to work here?"]
    job = top["asked_by"][0]["posting"]
    assert job["title"] and job["company"] and top["about"]

    async def say(q, value):
        return await ada.post(
            "/api/autoapply/gaps", json={"answers": [{"key": q["key"], "value": value}]}
        )

    r = await say(top, "Benefits")
    assert r.status_code == 422 and "Choose 3" in r.text
    assert (await say(top, "Benefits;Moon;Leadership")).status_code == 422
    assert (await say(top, "Benefits;Leadership;Remote Work")).json()["saved"] == 1
    assert (await say(then, "n/a")).json()["saved"] == 1
    async with maker() as db:
        kept = {a.value for a in (await db.execute(select(CandidateAnswer))).scalars()}
    assert {"Benefits;Leadership;Remote Work", "N/A"} <= kept


async def test_a_job_that_waited_before_the_notes_were_kept_shows_them_too(
    ada, discovery_source, maker
):
    old = [{k: v for k, v in q.items() if k not in formbook.EXTRAS} for q in form_questions()]
    got = await waiting(ada, discovery_source, old)
    assert not any(q["note"] or q["multi"] for q in got["questions"])
    async with maker() as db:
        p = (await db.execute(select(JobPosting))).scalar_one()
        p.questions = form_questions()
        await db.commit()
    got = (await ada.get("/api/autoapply/gaps")).json()
    assert sum(q["multi"] for q in got["questions"]) == 1
    assert "Select your top 3." in {q["note"] for q in got["questions"]}
    # and on the page of the application itself
    a = (await ada.get("/api/autoapply/applications")).json()["items"][0]
    assert any(n.get("multi") and n["options"] == FACTORS for n in a["needs_input"])


async def test_yes_with_a_few_words(ada, discovery_source, maker):
    sql = {
        "field": "q",
        "label": "Do you write SQL on production data yourself? Please elaborate.",
        "required": True,
    }
    got = await waiting(ada, discovery_source, [sql])
    q = got["questions"][0]
    assert q["control"] == "yesno" and q["details"]
    r = await ada.post(
        "/api/autoapply/gaps", json={"answers": [{"key": q["key"], "value": "yes. Every day."}]}
    )
    assert r.json()["saved"] == 1
    async with maker() as db:
        assert "Yes. Every day." in {
            a.value for a in (await db.execute(select(CandidateAnswer))).scalars()
        }


async def test_all_of_them_and_one_job_at_a_time(ada, discovery_source):
    def ask(n):
        return {"field": f"q{n}", "label": f"Tell us about gadget number {n}", "required": True}

    got = await waiting(
        ada, discovery_source, [ask(1), ask(2), ask(3)], [ask(4), ask(5)], [ask(6), ask(7), ask(8)]
    )
    asked = [q["question"][-1] for q in got["questions"]]
    assert len(asked) == 8 and got["more"] == 0
    assert set(asked[:2]) == {"4", "5"}, "the job that needs the fewest answers comes first"
    assert set(asked[2:5]) in ({"1", "2", "3"}, {"6", "7", "8"})


@pytest.mark.parametrize(
    ("label", "control", "details"),
    [
        ("This role is in person. Are you able to work from our Lagos office?", "yesno", False),
        ("If you live near Paris, are you willing to work from the office?", "yesno", False),
        ("Have you owned a data product? If so, please elaborate.", "yesno", True),
        ("Do you work for a partner of ours? If yes, what company?", "yesno", True),
        ("If you are serving notice, when would be your last working day?", "text", False),
        ("Please list the kinds of healthcare data you have worked with", "long", False),
    ],
)
def test_the_control_fits_the_question(label, control, details):
    v = gaps.view({"kind": "answer", "question": label})
    assert (v["control"], v["details"]) == (control, details)


def test_a_list_that_could_not_be_read_says_so():
    n = gaps.as_on_form(
        {"kind": "answer", "field": "q", "question": "Which of the places below?"},
        [{"field": "q", "kind": "choice", "label": "Which of the places below?"}],
    )
    assert gaps.view(n)["typed"]


def test_how_many_to_pick():
    assert how_many("Select your top 3.") == (3, 3)
    assert how_many("Choose up to two") == (None, 2)
    assert how_many("Pick at least 2") == (2, None)
    # an amount in the question is not a number of choices
    for said in ("a minimum of 10-12 hours per week", "at least 5 years", "at least 3+ projects",
                 "up to 25% travel", "at least 2 to 3 days on site"):  # fmt: skip
        assert how_many(f"Can you commit to {said}?") == (None, None)
    assert how_many("Select all that apply") == (None, None)


def test_yes_and_no_as_tick_boxes_are_one_answer():
    n = {"kind": "answer", "question": "Will you work from Paris?", "many": True}
    v = gaps.view({**n, "options": ["Yes", "No"]})
    assert v["control"] == "yesno" and not v["multi"]
    assert gaps.view({**n, "options": ["Mondays", "Fridays"]})["multi"]
