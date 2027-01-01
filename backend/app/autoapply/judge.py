"""What became of an application after its button was pressed.

One pure function: it is given the page before the press, the page now, and what the browser sent
since, and says one of four things:

* ``confirmed``    the employer's page says it has the application;
* ``refused``      it is certain that nothing arrived: the form kept it, or the site turned it down;
* ``human_check``  the page wants a person: a puzzle, an emailed code, or it took us for a robot;
* ``unknown``      anything else. It may have arrived, so it is never sent again by itself.

A refusal is looked for before a success ("was not successfully submitted" is not a success). Words
count only when they were not on the page before the press, and a success only when it says it has
happened, not that it will. An answer of 200 is no proof, but it does mean "do not send again".

The desktop app judges with the same rules (judge.js). The words live in judge_words.json, the
page is read by page_state.js, and both are the same files there. tests/autoapply/judge_cases.json
is run against both."""

import json
import re
import unicodedata
from collections.abc import Sequence
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any
from urllib.parse import unquote, urlsplit

CONFIRMED, REFUSED, HUMAN_CHECK, UNKNOWN = "confirmed", "refused", "human_check", "unknown"

_RAW: dict[str, Any] = json.loads(Path(__file__).with_name("judge_words.json").read_text())
_RX: dict[str, re.Pattern[str]] = {
    k: re.compile(v if isinstance(v, str) else "|".join(f"(?:{p})" for p in v), re.ASCII)
    for k, v in _RAW.items()
    if k != "about"
}
_BREAK = re.compile(r"[\n\r.!?;|\u2026\u2022\u00b7\u3002]+")
_ACCENT = re.compile(r"[\u0300-\u036f]")
_SPACE = re.compile(r"[\s\u00a0\ufeff]+")
# answers that leave it open whether the site kept the application: too slow, already there, busy
_OPEN = {408, 409, 425, 429, 499}


@dataclass(frozen=True)
class Page:
    """The page at one moment (page_state.js)."""

    url: str = ""
    text: str = ""
    errors: tuple[str, ...] = ()  # messages it shows about something being wrong
    bad: int = 0  # boxes marked as wrong
    form: bool | None = None  # is the application form still there? None: not known
    challenge: bool = False  # a human check is on screen
    checker: bool = False  # the page can run one, seen or not


@dataclass(frozen=True)
class Request:
    """One thing the browser sent after the press."""

    method: str = "GET"
    url: str = ""
    status: int | None = None  # None: no answer yet. 0: it ended without one
    kind: str = "fetch"  # document: the page itself went there. ping: a visit counter


@dataclass(frozen=True)
class Verdict:
    outcome: str
    evidence: str = ""
    clear: bool = False  # certain that nothing arrived
    why: str = ""  # challenge | checking | code | flagged | already | accepted | conflict


@dataclass(frozen=True)
class _Seen:
    fresh: list[str] = field(default_factory=list)  # sentences that were not there before
    errors: list[str] = field(default_factory=list)


def fold(text: str) -> str:
    low = unicodedata.normalize("NFD", text.lower())
    low = _ACCENT.sub("", low).replace("\u00df", "ss")
    low = re.sub(r"[\u2018\u2019\u00b4`]", "'", low)
    return _SPACE.sub(" ", re.sub(r"[\u2010-\u2015]", "-", low)).strip()


def _new(parts: list[str], before: str) -> list[str]:
    return [p.strip() for p in parts if fold(p) and fold(p) not in before]


def _has(name: str, sentences: Sequence[str]) -> str:
    """The first sentence that says it (and not "if it does not..."), or ""."""
    for s in sentences:
        low = fold(s)
        for m in _RX[name].finditer(low):
            if not _RX["not_yet"].search(low[: m.start()]):
                return s[:200]
    return ""


def _proof(name: str, sentences: Sequence[str]) -> str:
    """The first sentence that says it happened: not that it will, and not that it did not."""
    for s in sentences:
        low = fold(s)
        for m in _RX[name].finditer(low):
            if _RX["not_yet"].search(low[: m.start()]) or _RX["negated"].search(low[: m.end()]):
                continue
            return s[:200]
    return ""


def _places(url: str) -> list[str]:
    """The last two parts of the address's path (and of a path kept after the #)."""
    try:
        parts = urlsplit(url or "")
    except ValueError:
        return []
    out: list[str] = []
    tail = parts.fragment.lstrip("!")
    for path in (parts.path, tail if tail.startswith("/") else ""):
        names = [x for x in path.split("?")[0].split("/") if x]
        for x in names[-2:]:
            x = re.sub(r"\.(html?|php|aspx?|jsp)$", "", fold(unquote(x)))
            out.append(re.sub(r"[_ ]", "-", x))
    return out


def _arrived_at(before: str, after: str) -> bool:
    """A new address with a part that is exactly "thanks", "confirmation"...: never a piece of a
    longer word (/appliedintuition/) and never one the form's own address already had."""
    if not after or after == before:
        return False
    old = _places(before)
    return any(_RX["place"].search(x) and x not in old for x in _places(after))


def writes(requests: Sequence[Request]) -> list[Request]:
    """The requests that could have carried the application: not reading, not measuring visits."""
    out = [
        r
        for r in requests
        if r.method.upper() not in ("GET", "HEAD", "OPTIONS")
        and not _RX["noise"].search(fold(r.url))
    ]
    if not out:  # an old-fashioned form sends its answers in the address
        out = [r for r in requests if r.kind == "document" and "?" in r.url]
    return out


def _no(status: int | None) -> bool:
    return status is not None and 400 <= status < 500 and status not in _OPEN


def proof(before: Page, after: Page) -> str:
    """The employer's own words that it has the application, or its confirmation address, or ""."""
    fresh = _new(_BREAK.split(after.text), fold(before.text))
    said = _proof("confirmed", fresh)
    if said:
        return said
    return after.url[:200] if not after.form and _arrived_at(before.url, after.url) else ""


# What is kept of an employer's page that took the form away and said no, and what follows it.
DECLINED = "The employer's site did not take it: "


def _declined(sentences: Sequence[str]) -> str:
    """The page says outright that the application was not submitted, and why, or ""."""
    for i, s in enumerate(sentences):
        if _RX["declined"].search(fold(s)):
            rest = [x.strip().rstrip(".") for x in sentences[i + 1 : i + 3] if x.strip()]
            # with no reason beside it, it may as well be a page that lost the answer
            return ". ".join([s.strip().rstrip("."), *rest])[:240] if rest else ""
    return ""


def declined(text: str) -> str:
    """The same for a kept page."""
    said = _BREAK.split(text)
    if _proof("confirmed", said) or _has("flagged", said):
        return ""
    return _declined([s for s in said if s.strip()])


def turned_away(text: str) -> bool:
    """A kept page that says both: it took us for a robot, and it did not take the application."""
    said = _BREAK.split(text)
    return bool(_has("flagged", said) and _has("not_sent", said)) and not _proof("confirmed", said)


def judge(
    before: Page,
    after: Page,
    requests: Sequence[Request] | None = None,
    *,
    final: bool = False,
) -> Verdict:
    """What became of it. `requests` is None when nobody was watching what the browser sent;
    `final` when the page has been given its time and will not say more."""
    old = fold(before.text)
    fresh = _new(_BREAK.split(after.text), old)
    # an error counts only if it came up after the press: many forms always show "* is required"
    wrong = _new(list(after.errors), "\n".join(fold(e) for e in before.errors) + "\n" + old)
    said = fresh + wrong
    sent = None if requests is None else writes(requests)
    clear = sent is not None and all(_no(r.status) for r in sent)  # nothing went, or all refused
    last = sent[-1].status if sent else None
    waiting = any(r.status is None for r in sent or [])
    answered_no = bool(sent) and not waiting and _no(last)
    held = sent == []  # the form itself kept it: nothing left the browser
    here = after.form is True

    strong = _proof("confirmed", fresh)
    no = _has("not_sent", said)
    settled = not waiting and (not sent or (last is not None and 0 < last < 500))
    # --- the page wants a person
    if flagged := _has("flagged", said):
        told = bool(no) and settled and not strong  # it says itself that it did not take it
        return Verdict(HUMAN_CHECK, flagged, (clear and here) or told, "flagged")
    if code := _has("code", said):
        return Verdict(HUMAN_CHECK, code, clear, "code")
    if after.challenge and not before.challenge and not strong:
        return Verdict(HUMAN_CHECK, "", clear, "challenge")
    # --- it says no
    broke = _has("went_wrong", said)
    why = _declined(fresh)
    if no or broke or why:
        words = no or broke or why
        if strong:
            return Verdict(UNKNOWN, words, why="conflict")
        if why and not here and settled:
            return Verdict(REFUSED, why, True, "declined")
        if here and (held or answered_no or (bool(no) and settled)):
            return Verdict(REFUSED, words, True)
        return Verdict(UNKNOWN, words)
    # --- it says yes
    turned_down = bool(sent) and clear
    if strong or (not after.form and _arrived_at(before.url, after.url)):
        words = strong or after.url[:200]
        return Verdict(UNKNOWN, words, why="conflict") if turned_down else Verdict(CONFIRMED, words)
    took = any(r.status is not None and 200 <= r.status < 400 for r in sent or [])
    if after.form is False and took and (thanks := _proof("thanks", fresh)):
        return Verdict(CONFIRMED, thanks)
    # --- the form is still open and marks something as wrong
    complaint = _has("complaint", wrong)
    redrawn = bool(sent) and sent[-1].kind == "document" and last is not None and 200 <= last < 400  # type: ignore[index]
    if here and complaint and (held or answered_no or redrawn):
        return Verdict(REFUSED, complaint, True)
    if here and after.bad > before.bad and (held or answered_no):
        return Verdict(REFUSED, "", True)
    if final and here and (turned_down or (held and after.bad > 0)):
        return Verdict(REFUSED, "", True)
    if final and here and held and (stays := _has("complaint", after.errors)):
        return Verdict(REFUSED, stays, True)  # the same message as after the press before
    # it was pressed long ago and nothing has left the browser: the page waits for its own check
    if final and held and after.checker and after.form is not False and after.url == before.url:
        return Verdict(HUMAN_CHECK, "", True, "checking")
    if already := _has("already", fresh):
        return Verdict(UNKNOWN, already, why="already")
    return Verdict(UNKNOWN, why="accepted" if took else "")


def page_from(state: dict[str, Any]) -> Page:
    """What page_state.js read, whoever ran it."""
    form = state.get("form")
    return Page(
        url=str(state.get("url") or ""),
        text=str(state.get("text") or ""),
        errors=tuple(str(e) for e in state.get("errors") or []),
        bad=int(state.get("bad") or 0),
        form=form if isinstance(form, bool) else None,
        challenge=bool(state.get("challenge")),
        checker=bool(state.get("checker")),
    )


def requests_from(raw: Any) -> list[Request] | None:
    if not isinstance(raw, list):
        return None
    return [
        Request(
            method=str(r.get("method") or "GET"),
            url=str(r.get("url") or ""),
            status=r["status"] if isinstance(r.get("status"), int) else None,
            kind=str(r.get("kind") or "fetch"),
        )
        for r in raw
        if isinstance(r, dict)
    ]
