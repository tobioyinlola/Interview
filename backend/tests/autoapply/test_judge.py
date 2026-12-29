"""The verdict on a pressed application: the shared cases, which desktop/test/judge.test.js runs too."""

import json
from pathlib import Path

import pytest

from app.autoapply import judge

CASES = json.loads(Path(__file__).with_name("judge_cases.json").read_text())


@pytest.mark.parametrize("case", CASES, ids=lambda c: c["name"])
def test_shared_case(case):
    got = judge.judge(
        judge.page_from(case["before"]),
        judge.page_from(case["after"]),
        judge.requests_from(case["requests"]),
        final=case.get("final", False),
    )
    assert (got.outcome, got.clear, got.why) == (case["want"], case["clear"], case["why"]), got
    if "evidence" in case:
        assert got.evidence == case["evidence"]


def test_a_refusal_is_only_ever_certain():
    """`refused` lets the form be corrected and pressed again, so it must always be clear."""
    assert all(c["clear"] for c in CASES if c["want"] == "refused")


def test_one_broken_request_is_not_read_as_an_answer():
    assert judge.requests_from("x") is None
    assert judge.requests_from([{"method": "POST", "url": "u", "status": "200"}, 3]) == [
        judge.Request("POST", "u", None)
    ]
