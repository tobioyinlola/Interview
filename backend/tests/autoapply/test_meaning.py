"""What questions mean, and what three invented people truly answer: a labelled set of questions as
forms ask them (questions.json). An answer that is not theirs is wrong and an unanswered one is
only unsure: nothing the person alone may say may ever be wrong."""

import json
from pathlib import Path
from typing import Any

from app.autoapply import places
from app.autoapply.meaning import Question, understand
from app.autoapply.planner import Answer, answer
from tests.autoapply.people import PEOPLE

CASES: list[dict[str, Any]] = json.loads(
    Path(__file__).with_name("questions.json").read_text("utf-8")
)["questions"]
JOB = {
    "company": "Acme",
    "title": "Software Engineer",
    "region": "United States",
    "salary_currency": "USD",
}


def asked(case: dict[str, Any]) -> Question:
    options = tuple(case.get("options", ()))
    return Question(
        label=case["label"],
        kind=case.get("kind") or ("choice" if options else "text"),
        options=options,
        required=case.get("required", True),
        section=case.get("section", ""),
        itype=case.get("itype", ""),
        key=case.get("key", ""),
    )


def said(case: dict[str, Any], who: str) -> Answer:
    q = asked(case)
    return answer(q, understand(q), PEOPLE[who], {**JOB, **case.get("job", {})})


def misread(case: dict[str, Any]) -> list[str]:
    m = understand(asked(case))
    return [
        f"{case['label'][:80]!r}: {k} is {getattr(m, k)!r}, not {want!r}"
        for k, want in case["expect"].items()
        if getattr(m, k) != want
    ]


def test_the_set_is_large_and_has_the_real_wordings():
    assert len(CASES) >= 300
    assert sum(c["from"] == "real form" for c in CASES) >= 68


def test_no_question_is_answered_wrongly():
    wrong, right, unsure, sensitive = [], 0, [], 0
    for case in CASES:
        only_theirs = understand(asked(case)).sensitive
        for who, want in case["answers"].items():
            got = said(case, who)
            sensitive += only_theirs
            if got.value == (want or ""):
                right += 1
            elif not got.ok:
                unsure.append(f"{who}: {case['label'][:80]!r} wants {want!r}")
            else:
                wrong.append(f"{who}: {case['label'][:80]!r}: {got.value!r}, not {want!r}")
    total = right + len(unsure) + len(wrong)
    print(f"\n{len(CASES)} questions, {total} answers ({sensitive} only the person may give):")
    print(f"right {right / total:.1%}, unsure {len(unsure) / total:.1%}, wrong {len(wrong)}")
    print("\n".join(unsure))
    assert not wrong, "\n".join(wrong)
    assert right / total >= 0.97


def test_questions_are_read_for_what_they_are():
    bad = [x for case in CASES for x in misread(case)]
    assert not bad, "\n".join(bad)


def test_every_country_goes_by_its_own_name():
    """One that is missing would be taken for its neighbour, or for no country at all."""
    asked = "Are you a citizen of Cuba, Iran, North Korea, South Sudan, Sudan or Syria?"
    assert understand(Question(asked)).place == "cuba/iran/north korea/south sudan/sudan/syria"
    assert places.named("Korea") == places.named("Republic of Korea") == ["south korea"]
    for name in ("Yemen", "Eritrea", "Haiti", "Djibouti", "Lesotho", "Mauritania", "Palestine"):
        assert places.named(name) == [name.lower()]
    assert "" not in places.CURRENCY.values()
