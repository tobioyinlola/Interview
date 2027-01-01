"""Fix the cause of a failure, then try once more.

A failed application is not simply skipped: the reason is read, and when it is one the app can do
something about, the application goes back in the queue once, with that fix applied when it runs
again (the form is read fresh, answers are put into the form's own words, questions the page adds
are answered from the CV, fields are filled another way, slow pages are given longer). If the same
application fails again, it is reported with its reason; it never loops.

Only failures where nothing reached the employer come here: an unclear outcome is never repeated."""

import re

# (pattern in the failure message, what is done about it)
FIXES: tuple[tuple[re.Pattern[str], str], ...] = (
    (
        re.compile(r"no choice matching|not one of", re.I),
        "your answer is put into the form's own choices",
    ),
    (
        re.compile(r"still needs|still asks|missing entry|is required|required field", re.I),
        "the question the form still needed is answered",
    ),
    (
        re.compile(r"could not be filled in|could not be pressed|did not accept it|refused", re.I),
        "the form is filled in again another way and checked before sending",
    ),
    (
        re.compile(r"did not move on|next step|took too long|did not load|did not come back", re.I),
        "the page is given longer to load and read again",
    ),
    (
        re.compile(r"no application form was found|could not be carried out", re.I),
        "the page is searched again for its application form (pressing its Apply button)",
    ),
)
# failures no retry can change
FINAL = re.compile(
    r"no longer open|flagged|automated|sign in|too large|did not match what the server prepared"
    r"|not a public https|site did not take it",
    re.I,
)


def plan(message: str) -> str | None:
    """What will be done about this failure before trying again, or None when nothing can be."""
    if not message or FINAL.search(message):
        return None
    for pattern, fix in FIXES:
        if pattern.search(message):
            return fix
    return None
