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


@pytest.mark.parametrize(
    ("q", "cat"),
    [
        ("Given an array of integers, find two that add up to a target.", "dsa"),
        ("Reverse a linked list in place.", "dsa"),
        ("Find the longest substring without repeating characters.", "dsa"),
        ("Implement an LRU cache with O(1) get and put.", "dsa"),
        ("Count the islands in a grid using BFS.", "dsa"),
        ("Write a query for the second highest salary.", "sql"),
        ("Explain the difference between INNER JOIN and LEFT JOIN with an example query.", "sql"),
        ("Design a URL shortener. How would it scale?", "design"),
        ("How would you design a rate limiter?", "design"),
        ("When would you use useMemo in React?", "frontend"),
        ("Build a debounced search component in Vue.", "frontend"),
        ("How do you secure a REST API with JWT in Django?", "backend"),
        ("What is wrong with this code? It prints the wrong total.", "debugging"),
        ("What will this print: for var i in a closure loop?", "debugging"),
        ("Write the if else logic for a leap year.", "logic"),
        ("What is the difference between a process and a thread?", "concept"),
    ],
)
def test_each_question_gets_the_module_for_its_kind(q, cat):
    assert technical.category(q) == cat
    assert technical.wants_code(q, "technical")


def test_the_system_prompt_is_the_base_plus_the_modules_instructions():
    dsa = technical.system_for("Given an array, find the longest increasing subsequence.")
    assert "TECHNICAL interview" in dsa and "Module: data structures and algorithms" in dsa
    assert "Brute force:" in dsa and "Pattern:" in dsa
    assert "Module: system and software design" in technical.system_for("Design a chat system.")
    assert "Module: SQL" in technical.system_for("Write a SQL query with a window function.")


def test_stacks_are_cleaned_and_labelled():
    assert technical.clean_stack(["react", "nope", "react", "django"]) == "react,django"
    assert len(technical.clean_stack(list(technical.FRAMEWORKS)).split(",")) == 6
    assert technical.stack_labels("react,django,zzz") == "React, Django"


async def test_the_level_and_stack_reach_the_prompt(alice, answer_llm):
    answer_llm.script = lambda m: [CODE_ANSWER]
    sid = await new_session(
        alice,
        kind="technical",
        code_language="typescript",
        tech_stack=["react", "nextjs"],
        tech_level="junior",
    )
    got = (await alice.get(f"/api/sessions/{sid}")).json()
    assert got["tech_stack"] == ["react", "nextjs"] and got["tech_level"] == "junior"
    await ask(alice, sid, "Build a counter component that saves to localStorage.")
    user = answer_llm.calls[-1]["user"]
    assert "Stack: React, Next.js" in user and "Interview level: Junior" in user
    assert "Module: frontend" in answer_llm.calls[-1]["system"]


async def test_an_unknown_level_or_too_many_frameworks_is_refused(alice):
    r = await alice.post("/api/sessions", json={"kind": "technical", "tech_level": "wizard"})
    assert r.status_code == 422
    r = await alice.post("/api/sessions", json={"kind": "technical", "tech_stack": ["react"] * 7})
    assert r.status_code == 422


async def test_a_follow_up_sees_the_previous_code(alice, answer_llm):
    answer_llm.script = lambda m: [CODE_ANSWER]
    sid = await new_session(alice, kind="technical")
    await ask(alice, sid, "Write a function that finds two numbers that add up to a target.")
    first = answer_llm.calls[-1]["user"]
    assert "<previous_answer>" not in first
    await ask(alice, sid, "Can you make it use less memory? What if the list is sorted?")
    second = answer_llm.calls[-1]["user"]
    assert "<previous_answer>" in second and "def two_sum(nums, target):" in second
    assert "SOURCES" not in second.split("<previous_answer>")[1].split("</previous_answer>")[0]


async def test_a_stronger_model_can_be_named_for_technical_answers(alice, answer_llm, settings):
    settings.openai_code_model = "gpt-code-test"
    answer_llm.script = lambda m: [CODE_ANSWER]
    sid = await new_session(alice, kind="technical")
    await ask(alice, sid, "Write a function that reverses a string.")
    assert answer_llm.calls[-1]["model"] == "gpt-code-test"
    await ask(alice, sid, "Tell me about a time you led a team?")  # not technical: the usual model
    assert answer_llm.calls[-1]["model"] is None
