import pytest

from app.services import technical
from tests.test_suggest import alice, ask, new_session, text_of  # noqa: F401, F811

CODE_ANSWER = (
    "TYPE: function\n"
    "ANSWER:\n"
    "Use a hash map from value to index so one pass finds the pair.\n"
    "```python\n"
    "def two_sum(nums, target):\n"
    "    seen = {}\n"
    "    for i, n in enumerate(nums):\n"
    "        if target - n in seen:\n"
    "            return [seen[target - n], i]\n"
    "        seen[n] = i\n"
    "    return []\n"
    "```\n"
    "Complexity: O(n) time, O(n) space\n"
    "Edge cases: empty list, no pair, duplicates\n"
    "Test: two_sum([2,7,11,15], 9) -> [0, 1]\n"
    "SOURCES:\n- [general]\n"
)


@pytest.mark.parametrize(
    "q",
    [
        "Write a function that returns the indices of two numbers that add up to a target.",
        "Can you implement an LRU cache?",
        "What is the time complexity of binary search?",
        "Write a SQL query to find the second highest salary.",
        "Given a string, check whether it is a palindrome.",
        "How would you design a rate limiter?",
    ],
)
def test_coding_tasks_are_recognised(q):
    assert technical.is_technical(q)


@pytest.mark.parametrize(
    "q",
    [
        "Tell me about a time you led a project under a tight deadline?",
        "Why do you want to work here?",
        "What is your biggest weakness?",
    ],
)
def test_personal_questions_are_not_technical(q):
    assert not technical.is_technical(q)
    assert not technical.wants_code(q, "technical")  # even in a technical interview


def test_a_technical_interview_answers_other_questions_with_the_code_prompt():
    assert technical.wants_code("How does garbage collection work in Java?", "technical")
    assert not technical.wants_code("How does garbage collection work in Java?", "general")


async def test_a_technical_session_answers_with_code_and_is_not_checked_against_the_cv(
    alice, answer_llm, db
):
    answer_llm.script = lambda m: [CODE_ANSWER]
    sid = await new_session(alice, kind="technical", code_language="python")
    events = await ask(
        alice, sid, "Write a function that finds two numbers in a list that add up to a target."
    )
    assert "```python" in text_of(events)
    assert events[-1][0] == "done" and events[-1][1]["grounding_flags"] == []
    call = answer_llm.calls[-1]
    assert "TECHNICAL interview" in call["system"]
    assert "Code language: Python 3" in call["user"]
    assert call["max_tokens"] > 450  # room for the code itself


async def test_a_general_session_keeps_short_notes_for_a_personal_question(alice, answer_llm):
    sid = await new_session(alice)
    await ask(alice, sid, "Tell me about a time you led a project under a tight deadline?")
    assert "MOCK job interview" in answer_llm.calls[-1]["system"]


async def test_a_session_remembers_its_kind_and_language(alice):
    sid = await new_session(alice, kind="technical", code_language="sql")
    got = (await alice.get(f"/api/sessions/{sid}")).json()
    assert got["kind"] == "technical" and got["code_language"] == "sql"
    default = (await alice.get(f"/api/sessions/{await new_session(alice)}")).json()
    assert default["kind"] == "general" and default["code_language"] == "python"


async def test_an_unknown_language_is_refused(alice):
    r = await alice.post("/api/sessions", json={"kind": "technical", "code_language": "cobol"})
    assert r.status_code == 422
