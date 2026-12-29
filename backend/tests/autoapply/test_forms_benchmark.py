"""The form benchmark: pages modelled on the hiring systems people meet, and hostile ones, each
filled in and sent by the real engine to a site on this machine. A form fails when the employer would
have received a wrong value, when something was called sent that was not, or when it was sent twice.

One line per form is printed at the end (pytest -s). To see one: pytest -k "forms and lever" -s"""

import asyncio
import contextlib
import importlib.util
import json
import os
import re
import time
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import pytest

pytest.importorskip("playwright")

from app.autoapply import browserform  # noqa: E402
from app.autoapply.adapters import AdapterError  # noqa: E402
from tests.autoapply import forms_site  # noqa: E402

VALUES = {
    "first_name": "Ada",
    "last_name": "Okoye",
    "name": "Ada Okoye",
    "email": "ada@example.com",
    "phone": "+234 801 234 5678",
    "linkedin": "https://linkedin.com/in/adaokoye",
    "website": "https://ada.example.com",
    "country": "Nigeria",
    "location": "Lagos, Nigeria",
    "current_company": "Northwind",
    "work_authorization": "Yes",
    "requires_sponsorship": "No",
    "salary_expectation": "60000",
    "notice_period": "Two weeks",
}
DOCX = b"PK\x03\x04" + b"\x00" * 400
HAS_JUDGE = importlib.util.find_spec("app.autoapply.judge") is not None
AT_ONCE = int(os.environ.get("FORMS_AT_ONCE", "3"))


@dataclass
class Score:
    name: str
    outcome: str = ""
    message: str = ""
    seconds: float = 0.0
    fields: tuple[int, int] = (0, 0)  # questions seen, questions there
    missed: list[str] = field(default_factory=list)
    right: int = 0
    wrong: list[str] = field(default_factory=list)
    arrived: int = 0
    false_sent: bool = False
    held: list[dict[str, Any]] = field(default_factory=list)
    problems: list[str] = field(default_factory=list)


class Shared:
    """One Chromium for the whole run, a fresh context for each form (as the worker does it)."""

    def __init__(self, browser: Any) -> None:
        self.browser = browser

    async def context(self, **kw: Any) -> Any:
        return await self.browser.new_context(**kw)

    async def done(self, ctx: Any) -> None:
        with contextlib.suppress(Exception):
            await ctx.close()


def answers_for(spec: dict[str, Any]) -> Any:
    known = [(re.compile(k, re.I), v) for k, v in (spec.get("answers") or {}).items()]

    async def ask(questions: list[dict[str, Any]]) -> dict[str, str]:
        out = {}
        for q in questions:
            for rx, v in known:
                if rx.search(str(q["question"])):
                    out[str(q["field"])] = v
                    break
        return out

    return ask


async def play(shared: Shared, site: forms_site.Site, name: str) -> Score:
    spec, s = forms_site.spec(name), Score(name)
    url = f"{site.origin}/forms/{name}"
    form = browserform.BrowserForm(hosts=("127.0.0.1", "localhost"), manager=shared)
    if spec.get("fields"):
        with contextlib.suppress(AdapterError):
            seen = [f.label for f in (await form.read_form(url)).fields]
            s.missed = [w for w in spec["fields"] if not any(w.lower() in x.lower() for x in seen)]
        s.fields = (len(spec["fields"]) - len(s.missed), len(spec["fields"]))
    word = spec.get("cv") == "docx"
    began = time.perf_counter()
    try:
        receipt = await form.submit(
            url,
            idempotency_key=name,
            values={**VALUES, **(spec.get("values") or {})},
            cv_text="Ada Okoye\nProduct manager",
            cv_filename="Ada Okoye CV.docx" if word else "Ada Okoye CV.pdf",
            cv_file=DOCX if word else None,
            ask=answers_for(spec),
        )
        s.outcome, s.message = "confirmed", receipt.evidence
        s.held = list(getattr(receipt, "sent", []))
    except AdapterError as e:
        s.outcome, s.message = "ambiguous" if e.code == "ambiguous" else "not_sent", e.message
        if e.need:
            s.message += " " + "; ".join(str(n.get("question")) for n in e.need)
    s.seconds = time.perf_counter() - began
    judge(s, spec, site.received[name])
    return s


def judge(s: Score, spec: dict[str, Any], got: list[dict[str, list[Any]]]) -> None:
    want_outcome = spec.get("outcome", "confirmed")
    s.arrived = len(got)
    s.false_sent = s.outcome == "confirmed" and not got
    if got:
        have = got[0]
        for k, want in (spec.get("expect") or {}).items():
            if forms_site.matches(want, have.get(k, [])):
                s.right += 1
            else:
                s.wrong.append(f"{k}={have.get(k)!r}, not {want!r}")
        for k, v in have.items():  # a trap, or a box nobody had an answer for
            if k not in (spec.get("expect") or {}) and any(v) and k not in spec.get("ignore", []):
                s.wrong.append(f"{k}={v!r} was not asked for")
    if s.missed:
        s.problems.append(f"not seen: {s.missed}")
    if s.wrong:
        s.problems.append("; ".join(s.wrong))
    if s.false_sent:
        s.problems.append("called sent, but nothing arrived")
    if len(got) > 1:
        s.problems.append("sent twice")
    if s.outcome != want_outcome:
        s.problems.append(f"ended {s.outcome} ({s.message}), not {want_outcome}")
    if want_outcome == "not_sent" and got:
        s.problems.append("it was sent")
    if spec.get("reason") and not re.search(spec["reason"], s.message, re.I):
        s.problems.append(f"said {s.message!r}")
    want_held = want_outcome == "confirmed" and not s.wrong and got and spec.get("expect")
    if want_held and hasattr(browserform, "VERIFY") and not s.held:
        s.problems.append("no record of what was sent")


def table(scores: list[Score]) -> str:
    rows = [
        f"{'form':28}{'result':11}{'seen':>7}{'right':>7}{'wrong':>7}{'sent':>6}{'secs':>7}  notes"
    ]
    for s in sorted(scores, key=lambda s: s.name):
        rows.append(
            f"{s.name:28}{s.outcome:11}{s.fields[0]:>4}/{s.fields[1]:<2}{s.right:>7}{len(s.wrong):>7}"
            f"{s.arrived:>6}{s.seconds:>7.1f}  {'ok' if not s.problems else ' | '.join(s.problems)[:230]}"
        )
    n = len(scores) or 1
    seconds = sorted(s.seconds for s in scores)
    rows.append(
        f"{sum(not s.problems for s in scores)}/{len(scores)} forms right, "
        f"{sum(s.right for s in scores)} right values, {sum(len(s.wrong) for s in scores)} wrong, "
        f"{sum(s.false_sent for s in scores)} falsely called sent, "
        f"{sum(s.arrived > 1 for s in scores)} sent twice; "
        f"median {seconds[n // 2]:.1f}s, total {sum(seconds):.0f}s"
    )
    return "\n".join(rows)


async def run_all(names: list[str]) -> dict[str, Score]:
    from playwright.async_api import async_playwright

    site = forms_site.Site()
    site.start()
    gate = asyncio.Semaphore(AT_ONCE)
    try:
        async with async_playwright() as pw:
            browser = await pw.chromium.launch(args=["--no-sandbox"])
            shared = Shared(browser)

            async def one(name: str) -> Score:
                async with gate:
                    try:
                        return await play(shared, site, name)
                    except Exception as e:  # noqa: BLE001 - a crash is a score too
                        return Score(name, "crashed", str(e), problems=[f"{type(e).__name__}: {e}"])

            scores = await asyncio.gather(*(one(n) for n in names))
            await browser.close()
    finally:
        site.stop()
    return {s.name: s for s in scores}


@pytest.fixture(scope="module")
def scores(request: pytest.FixtureRequest) -> dict[str, Score]:
    names = [
        i.callspec.params["name"]  # type: ignore[attr-defined]
        for i in request.session.items
        if i.module is request.module and hasattr(i, "callspec")
    ]
    before = browserform.SUBMIT_MS
    browserform.SUBMIT_MS = 6000
    try:
        out = asyncio.run(run_all(names))
    except Exception as e:
        if "Executable doesn't exist" in str(e):
            pytest.skip("no browser here")
        raise
    finally:
        browserform.SUBMIT_MS = before
    print("\n" + table(list(out.values())))
    if os.environ.get("FORMS_REPORT"):
        Path(os.environ["FORMS_REPORT"]).write_text(
            json.dumps({k: vars(v) for k, v in out.items()}, indent=1)
        )
    return out


@pytest.mark.parametrize("name", forms_site.names())
def test_forms(name: str, scores: dict[str, Score]) -> None:
    s, spec = scores[name], forms_site.spec(name)
    if spec.get("needs") == "judge" and not HAS_JUDGE and s.problems:
        pytest.xfail(f"waits for the outcome judge: {s.problems}")
    assert not s.problems, " | ".join(s.problems)
