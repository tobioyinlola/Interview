"""Fill in and submit an employer's own application form in a real browser.

Only forms on a short list of approved applicant-tracking sites are ever opened (`hosts`); any other
address is not "supported", so the application goes by email or waits for the candidate. The form is
read as it is right now, every answer comes from the candidate's confirmed facts or from something
they typed for this application, and a question nobody has answered is handed back to them: nothing
is guessed. A page that asks for a CAPTCHA, a sign-in or a payment is handed back too; none of that
is worked around.

The outcome is judged from the page after the button is pressed. If the page shows the employer's
thank-you, it is a success. If it shows the form's own errors, nothing was sent. If it shows
neither,
the result is unknown: the application is marked "ambiguous" and the candidate is asked what
happened, so it can never be sent twice by mistake.

Needs the optional `browser` extra (Playwright) and a Chromium. Checked against the live Greenhouse
and Lever application pages by reading them only; no real application was submitted while
building it."""

import asyncio
import contextlib
import hashlib
import json
import logging
import re
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field
from datetime import date, timedelta
from pathlib import Path
from typing import Any
from urllib.parse import urlsplit

from app.autoapply import ats, cvfile, judge
from app.autoapply.adapters import (
    AdapterError,
    Ask,
    FormField,
    FormReceipt,
    FormSchema,
    PagePicture,
    Progress,
    Watcher,
)
from app.services.url_guard import UrlRejected, validate_public_url, validate_url_syntax

log = logging.getLogger("app.autoapply.browserform")

# The sites whose forms are filled in. Greenhouse's own job boards were read in a real browser.
# Ashby's (jobs.ashbyhq.com) are built from its public page structure and tested on a copy of it,
# not yet seen in a real browser; both need a first supervised submission before anyone relies on
# them. Others are added in AUTOAPPLY_FORM_HOSTS only after they have been checked the same way.
# AUTOAPPLY_FORM_HOSTS="*" lets the app try ANY public https application link (see ANY_SITE below).
DEFAULT_HOSTS = tuple(h for p in ats.PROVIDERS if p.default_on for h in p.hosts)

# The setting that means "any public site". The form is still read first and filled only as far as
# the app can honestly answer it; a human check (CAPTCHA), a sign-in wall, an unknown required
# question or no form at all hands the job back to the person. Nothing here works round a site's
# own checks.
ANY_SITE = "*"

MAX_REVEALS = 4  # how often answering may open further questions on one screen
MAX_STEPS = 8  # screens a multi-step form may have
MAX_DOCUMENT_BYTES = 5 * 1024 * 1024  # most forms refuse more; the CV is a page or two
LOAD_MS = 45_000
SUBMIT_MS = 40_000
STATE_S = 10.0  # how long the page has to say how it looks
MAX_OPTIONS = 80
# What a script-drawn dropdown's choices look like: standard roles, or react-select's own classes.
OPTIONS = "[role=option], [class*=select__option], [id*='-option-']"

CLOSED_TEXT = re.compile(
    r"no longer (accepting|available|open)|position (has been |is )?(filled|closed)"
    r"|job (is |has been )?(closed|removed)|this (job|position|role) (is|has been) (closed|filled)"
    r"|page (you are looking for )?(was )?not found|404",
    re.I,
)
BLOCK_TITLE = re.compile(r"just a moment|access denied|attention required|are you a robot", re.I)
LOGIN_TEXT = re.compile(r"\b(sign in|log in|create an account) to (apply|continue)\b", re.I)
# Names forms use for what the facts hold: (name we answer under, what the form's label looks like)
CANON = (
    ("first_name", r"first.?name|given.?name"),
    ("last_name", r"last.?name|family.?name|surname"),
    ("email", r"e-?mail"),
    ("phone", r"phone|mobile|telephone"),
    ("linkedin", r"linked.?in"),
    ("github", r"github"),
    ("website", r"website|portfolio|personal (site|url)"),
    ("current_company", r"current (company|employer)|^org$|^employer"),
    ("country", r"^country"),
    ("location", r"location|^city\b|where are you (based|located)|^address"),
    ("name", r"^(legal |full |your )?name$"),
)
# Ashby's own names for its built-in questions
# Questions forms ask in their own words, under one name each, so one saved answer fits every form.
# Kept identical to desktop/src/auto/rules.js (a parity test compares them).
QUESTIONS = (
    ("requires_sponsorship", r"sponsor"),
    (
        "work_authorization",
        r"(legally|authori[sz]ed|eligible|right) .*work|work authori[sz]ation"
        r"|work (in|within) the (us|u\.s\.|united states|uk|country)",
    ),
    ("citizenship", r"citizen|nationality|permanent resident|green card"),
    ("security_clearance", r"clearance"),
    ("criminal_record", r"criminal|convicted|conviction|felony|misdemeanou?r"),
    ("relocate", r"relocat"),
    (
        "salary_expectation",
        r"(salary|compensation|pay) (expectation|requirement|range)|expected (salary|compensation)"
        r"|desired (salary|compensation)|salary (are you|do you|would you)"
        r"|salary .*(target|looking)",
    ),
    (
        "notice_period",
        r"notice period|how soon can you start|available to start|earliest .*start|start date"
        r"|when (can|could|would|are) you .*start",
    ),
    ("years_experience", r"years of .*experience|how many years"),
    (
        "how_heard",
        r"how did you (hear|find|learn)|where did you (hear|find|learn)|how .*hear about",
    ),
    ("cover_letter", r"cover letter"),
    ("eeo_gender", r"\bgender\b"),
    ("eeo_race", r"\brace\b|ethnic|hispanic|latino"),
    ("eeo_veteran", r"veteran"),
    ("eeo_disability", r"disabilit"),
    ("eeo_orientation", r"sexual orientation|lgbt"),
    ("eeo_transgender", r"transgender"),
    ("eeo_age", r"\byour (current )?age\b|\bage (range|group|bracket)"),
)
SHARED = {name for name, _ in QUESTIONS}
DECLINE = re.compile(
    r"decline|prefer not|do not wish|don'?t wish|do not want to (answer|say|disclose)|rather not"
    r"|not to (say|answer|disclose|identify)|choose not|no answer"
)
HEARD = (
    re.compile(r"job board"),
    re.compile(r"\bother\b"),
    re.compile(r"internet|online|search|website"),
)

SYSTEM_FIELDS = {
    "_systemfield_name": "name",
    "_systemfield_email": "email",
    "_systemfield_location": "location",
}

# The page as it is now, for the judge (the same script the desktop app uses).
STATE = (Path(__file__).with_name("page_state.js")).read_text()
# Required controls on screen that are still empty (checked before the submit button is pressed).
VALIDATE = (Path(__file__).with_name("validate_form.js")).read_text()

# Reads every control of the application form. The form is the one with a file input (the CV), or
# the whole page for forms drawn without a <form> tag.
# Reads every control of the application form (the one with a file input, else the whole page).
SCAN = (Path(__file__).with_name("scan_form.js")).read_text()
# For each box: what the form says is wrong with it, or null when nothing is.
REFUSED = """sels => sels.map(s => {
  let el = null;
  try { el = document.querySelector(s); } catch (e) { return null; }
  if (!el) return null;
  const said = e => { const r = e.getBoundingClientRect(), t = (e.innerText || '').trim();
    return r.width > 0 && r.height > 0 && t && t.length < 220 ? t.replace(/\\s+/g, ' ') : ''; };
  for (const a of ['aria-errormessage', 'aria-describedby'])
    for (const id of (el.getAttribute(a) || '').split(/\\s+/)) {
      const e = id && document.getElementById(id);
      if (e && said(e) && (a === 'aria-errormessage' || /error|invalid/i.test(e.className + e.id)))
        return said(e);
    }
  const same = x => x === el || (x.name && x.name === el.name);
  for (let n = el.parentElement, i = 0; n && i < 4; n = n.parentElement, i++) {
    const others = [...n.querySelectorAll('input:not([type=hidden]), select, textarea')];
    if (others.some(x => !same(x))) break;
    const e = [...n.querySelectorAll('[role=alert], [class*=error i], [class*=invalid i]')]
      .find(x => !x.contains(el) && said(x));
    if (e) return said(e);
  }
  if (el.getAttribute('aria-invalid') === 'true') return el.validationMessage || '';
  if (el.willValidate && !el.checkValidity()) return el.validationMessage || '';
  return null;
})"""
CHECKS = re.compile(
    r"recaptcha|hcaptcha|turnstile|challenges\.cloudflare|arkoselabs|funcaptcha|google\.com/maps"
    r"|youtube|doubleclick|googletagmanager",
    re.I,
)
# Which button sends the application (the same script the desktop app uses).
SUBMIT = (Path(__file__).with_name("submit_button.js")).read_text()
SUBMIT_AT = "[data-im-submit]"
# Where the cookie notice's accept button is (the same script the desktop app uses).
BANNER = (Path(__file__).with_name("banner.js")).read_text()


@dataclass
class Control:
    name: (
        str  # what we answer it under: a canonical name (email, first_name...) or the page's own id
    )
    label: str
    kind: str  # text | choice | file | declaration | captcha
    required: bool
    selector: str
    ctl: str  # text | select | combo | group | single | file
    options: list[str] = field(default_factory=list)
    multi: bool = False
    one: str = ""
    itype: str = ""  # the input's own type for a text box: email, tel, number, date, url...


def canonical(label: str, key: str) -> str:
    """The name the facts use for this question, when it plainly is one of the usual ones."""
    low, k = label.lower().strip(), key.lower()
    if k in SYSTEM_FIELDS:
        return SYSTEM_FIELDS[k]
    if len(low) <= 40:
        for name, pattern in CANON:
            if re.search(pattern, low):
                return name
    for name, pattern in CANON[:7]:  # first/last name, email, phone, linkedin, github, website
        if re.fullmatch(pattern, k) or k == name:
            return name
    return key


def semantic(label: str) -> str | None:
    """The name a question goes by, when it is one of the usual ones."""
    low = (label or "").lower()
    for name, pattern in QUESTIONS:
        if re.search(pattern, low):
            return name
    return None


def _consent(label: str) -> bool:
    from app.autoapply.answers import consent

    return consent(label)


def decline_index(options: list[str]) -> int | None:
    """The option that declines a voluntary question, if the form offers one."""
    for i, o in enumerate(options):
        if DECLINE.search(o.lower()):
            return i
    return None


def heard_index(options: list[str]) -> int | None:
    """How the candidate heard about the job: the app found it on a job board."""
    for rx in HEARD:
        for i, o in enumerate(options):
            if rx.search(o.lower()):
                return i
    return None


def resolve_values(controls: list["Control"], values: dict[str, str]) -> dict[str, str]:
    """Answers the app can honestly give itself: declining a voluntary self-identification, and
    where the job was found. Never overrides an answer the candidate has."""
    out: dict[str, str] = {}
    for c in controls:
        if not values.get(c.name) and c.kind == "declaration" and _consent(c.label):
            out[c.name] = "yes"  # an agreement box the candidate gave by turning Auto-Apply on
            continue
        if values.get(c.name) or not c.options or c.kind != "choice":
            continue
        i = None
        if c.name.startswith("eeo_"):
            i = decline_index(c.options)
        elif c.name == "how_heard":
            i = heard_index(c.options)
        if i is not None:
            out[c.name] = c.options[i]
    return out


def controls_from(raw: dict[str, Any]) -> list[Control]:
    """The scan turned into controls: kind, canonical name, options. Two different questions on one
    form never share a name ("authorized in the US?", "authorized in the UK?"): each keeps its own
    answer."""
    out = _controls_from(raw)
    seen: dict[str, str] = {}
    for c, r in zip(out, raw["controls"], strict=True):
        shared = c.name in SHARED and c.name in seen and seen[c.name] != c.label
        if shared and r["key"] != c.name:
            c.name = r["key"]
        seen.setdefault(c.name, c.label)
    return out


def _controls_from(raw: dict[str, Any]) -> list[Control]:
    out: list[Control] = []
    for c in raw["controls"]:
        label, ctl = c["label"], c["ctl"]
        options = [o for o in c["options"] if o][:MAX_OPTIONS] if len(c["options"]) <= 400 else []
        if ctl == "file":
            name = (
                "cover_letter"
                if re.search(r"cover", f"{label} {c['key']}", re.I)
                else "resume"
                if re.search(r"resume|cv|curriculum", f"{label} {c['key']}", re.I)
                else c["key"]
            )
            out.append(Control(name, label or name, "file", c["required"], c["selector"], ctl))
        elif ctl == "single":
            out.append(
                Control(
                    c["key"], c["one"] or label, "declaration", c["required"], c["selector"], ctl
                )
            )
        elif ctl == "buttons":
            slug = "q_" + re.sub(r"[^a-z0-9]+", "_", label.lower()).strip("_")[:50]
            out.append(
                Control(
                    semantic(label) or slug,
                    label or slug,
                    "choice",
                    c["required"],
                    c["selector"],
                    ctl,
                    options,
                )
            )
        elif ctl in ("group", "select", "combo"):
            std = canonical(label, c["key"]) if ctl != "group" else c["key"]
            name = (semantic(label) or std) if std == c["key"] else std
            out.append(
                Control(
                    name,
                    label or c["key"],
                    "choice",
                    c["required"],
                    c["selector"],
                    ctl,
                    options,
                    c["multi"],
                )
            )
        else:
            out.append(
                Control(
                    _text_name(label, c["key"]),
                    label or c["key"],
                    "text",
                    c["required"],
                    c["selector"],
                    ctl,
                    itype=str(c.get("type") or ""),
                )
            )
    return out


def _text_name(label: str, key: str) -> str:
    std = canonical(label, key)
    return (semantic(label) or std) if std == key else std


def schema_from(controls: list[Control], captcha: bool) -> FormSchema:
    fields = [FormField(c.name, c.label, c.required, c.kind, c.options) for c in controls]
    if captcha:
        fields.append(FormField("captcha", "Prove you are human", True, "captcha"))
    digest = hashlib.sha256(
        json.dumps([(f.name, f.kind, f.required, f.options) for f in fields]).encode()
    ).hexdigest()[:16]
    return FormSchema(fields, digest)


def norm(text: str) -> str:
    return re.sub(r"[^a-z0-9]+", " ", text.lower()).strip()


def pick(options: list[str], wanted: str) -> int | None:
    """The option that is the answer: the same words, else one containing them (or the reverse)."""
    w = norm(wanted)
    if not w:
        return None
    for i, o in enumerate(options):
        if norm(o) == w:
            return i
    for i, o in enumerate(options):
        n = norm(o)
        if n and min(len(n), len(w)) >= 2 and (f" {w} " in f" {n} " or f" {n} " in f" {w} "):
            return i  # whole words only: "No" is not found inside "Nigeria"
    return None


class BrowserForm:
    """The employer-form adapter that drives a real browser."""

    name = "browser"
    real = True

    def __init__(
        self,
        *,
        hosts: tuple[str, ...] | None = None,
        enabled_ats: set[str] | None = None,
        executable_path: str | None = None,
        proxy: dict[str, str] | None = None,
        launcher: Callable[[], Any] | None = None,
        manager: Any = None,
    ) -> None:
        # Explicit hosts (AUTOAPPLY_FORM_HOSTS) are the whole list. Without them, a form is
        # filled in when it belongs to an applicant-tracking system that is switched on (ats.py).
        self.hosts = tuple(h.lower() for h in hosts) if hosts else ()
        self.enabled_ats = enabled_ats if enabled_ats is not None else ats.enabled("")
        self.any_site = ANY_SITE in self.hosts
        self.executable_path = executable_path
        self.proxy = proxy
        self._launcher = launcher
        # the unified worker passes its BrowserManager: one Chromium reused, a fresh context each
        self.manager = manager
        self._busy = asyncio.Semaphore(1)  # one browser job at a time: it is heavy, and polite
        self.receipts: dict[str, FormReceipt] = {}

    # ------------------------------------------------------------------ what is allowed

    def _allowed(self, url: str) -> bool:
        parts = urlsplit(url)
        if ats.is_board(url) and (parts.hostname or "").lower() not in self.hosts:
            return False  # an advert on a job board, never the employer's own form
        if self.any_site:
            return self._public_syntax(url)
        if parts.scheme not in ("https", "http"):
            return False
        if self.hosts:
            return (parts.hostname or "").lower() in self.hosts
        system = ats.detect(url)
        return system.key in self.enabled_ats and not system.needs_account

    @staticmethod
    def _public_syntax(url: str) -> bool:
        """A public web address: no private or local network, no odd port, no login in the link."""
        try:
            validate_url_syntax(url)
        except UrlRejected:
            return False
        return True

    def supports(self, application_url: str) -> bool:
        parts = urlsplit(application_url or "")
        secure = parts.scheme == "https" or (parts.hostname or "") in ("127.0.0.1", "localhost")
        return bool(secure and self._allowed(application_url))

    async def _public(self, url: str) -> bool:
        """The same, and the name really points at a public address (checked on the network)."""
        try:
            await validate_public_url(url)
        except UrlRejected:
            return False
        return True

    # ------------------------------------------------------------------ the browser

    async def _open(self, pw: Any) -> Any:
        opts: dict[str, Any] = {"args": ["--no-sandbox"]}
        if self.executable_path:
            opts["executable_path"] = self.executable_path
        if self.proxy:
            opts["proxy"] = self.proxy
        return await pw.chromium.launch(**opts)

    async def _session(self, url: str) -> tuple[Any, Any, Callable[[], Awaitable[None]], ats.Ats]:
        """(page, scan, close, system) with the form on screen. Raises AdapterError, having closed
        it."""
        if not self.supports(url) or (self.any_site and not await self._public(url)):
            raise AdapterError("rejected", "That form is not one we are approved to fill in.")
        try:
            from playwright.async_api import async_playwright
        except ImportError:
            raise AdapterError(
                "unavailable", "The browser for application forms is not installed.", transient=True
            ) from None
        if self.manager is not None:
            ctx = await self.manager.context(accept_downloads=False)

            async def close() -> None:
                await self.manager.done(ctx)

        else:
            pw = await async_playwright().start()
            try:
                browser = await self._open(pw)
                ctx = await browser.new_context(accept_downloads=False)
            except Exception as exc:  # noqa: BLE001
                await pw.stop()
                raise _read_error(exc) from None

            async def close() -> None:
                with contextlib.suppress(Exception):
                    await browser.close()
                await pw.stop()

        try:

            async def guard(route: Any) -> None:  # the page may not wander off to any other site
                req = route.request
                if req.is_navigation_request() and not (
                    await self._public(req.url) if self.any_site else self._allowed(req.url)
                ):
                    await route.abort()
                else:
                    await route.continue_()

            await ctx.route("**/*", guard)
            page = await ctx.new_page()
            resp = await page.goto(url, wait_until="domcontentloaded", timeout=LOAD_MS)
            if resp is not None and resp.status >= 500:
                raise AdapterError(
                    "unavailable", "The employer's site had a problem.", transient=True
                )
            # a closed job has no form: said below, not "too slow"
            with contextlib.suppress(Exception):
                await page.wait_for_selector("input, select, textarea", timeout=15_000)
            await page.wait_for_timeout(1500)  # forms drawn by script finish filling in
            scan = await page.evaluate(SCAN)
            if await dismiss_banner(page):  # a cookie notice first, with the mouse
                scan = await page.evaluate(SCAN)
            inside = await _embedded_form(page, scan)
            if inside:  # a career page that shows its hiring system's form in a frame
                await page.goto(inside, wait_until="domcontentloaded", timeout=LOAD_MS)
                scan = await _settle(page)
            # the form may be behind the page's own Apply button: press it (or follow its link)
            for _hop in range(2):
                apply = scan.get("apply")
                few = not scan["controls"] or (not scan.get("upload") and len(scan["controls"]) < 3)
                if not apply or not few:
                    break
                try:
                    href = str(apply.get("href") or "")
                    if href.lower().startswith("https://"):
                        await page.goto(href, wait_until="domcontentloaded", timeout=LOAD_MS)
                    else:
                        await page.locator(apply["selector"]).first.click(timeout=8000)
                    scan = await _settle(page)
                    inside = await _embedded_form(page, scan)
                    if inside:
                        await page.goto(inside, wait_until="domcontentloaded", timeout=LOAD_MS)
                        scan = await _settle(page)
                except Exception:  # noqa: BLE001 - the button did not lead anywhere: read what is here
                    break
            system = ats.detect(page.url) if inside else ats.detect(url)
            if system.key == "generic":  # a company's own domain: the page may say which system
                system = ats.detect(url, (await page.content())[:200_000])
        except AdapterError:
            await close()
            raise
        except Exception as exc:  # noqa: BLE001 - the browser's own errors, in one place
            await close()
            raise _read_error(exc) from None
        if BLOCK_TITLE.search(scan["title"] or ""):
            await close()
            raise AdapterError(
                "rejected", "The employer's site asked for a human check we cannot do."
            )
        if LOGIN_TEXT.search(scan["text"]) or system.needs_account:
            await close()
            raise AdapterError("rejected", "The employer asks you to sign in to apply.")
        if not scan["controls"]:
            await close()
            if CLOSED_TEXT.search(scan["text"]):
                raise AdapterError("rejected", "This job is no longer open.")
            raise AdapterError("rejected", "No application form was found on that page.")
        if system.key == "generic" and not _looks_like_application(scan):
            await close()  # a newsletter, a search box: nothing to apply with
            raise AdapterError("rejected", "No application form was found on that page.")
        return page, scan, close, system

    # ------------------------------------------------------------------ read, submit, receipts

    async def read_form(self, application_url: str) -> FormSchema:
        async with self._busy:
            page, scan, close, _ = await self._session(application_url)
            try:
                controls = controls_from(scan)
                for c in controls:  # a dropdown drawn by script shows its choices only when opened
                    if c.ctl == "combo" and not c.options:
                        c.options = await _open_choices(page, c)
                return schema_from(controls, bool(scan["captcha"]))
            finally:
                await close()

    async def submit(
        self,
        application_url: str,
        *,
        idempotency_key: str,
        values: dict[str, str],
        cv_text: str,
        cv_filename: str,
        cv_file: bytes | None = None,  # the CV as uploaded; else a PDF of the text
        progress: Progress | None = None,
        ask: Ask | None = None,
        watcher: Watcher | None = None,
    ) -> FormReceipt:
        if idempotency_key in self.receipts:
            return self.receipts[idempotency_key]  # the same intent again changes nothing
        async with self._busy:
            page, scan, close, system = await self._session(application_url)
            showing = asyncio.create_task(_show(page, watcher)) if watcher else None
            wire = Wire(page)
            try:
                receipt = await self._complete(
                    page,
                    wire,
                    scan,
                    system,
                    idempotency_key,
                    values,
                    cv_text,
                    cv_filename,
                    progress,
                    cv_file,
                    ask,
                )
                self.receipts[idempotency_key] = receipt
                return receipt
            except AdapterError as exc:
                if wire.pressed and exc.code not in ("ambiguous", "human_check"):
                    raise AdapterError("ambiguous", UNSURE) from exc
                raise
            except Exception as exc:  # noqa: BLE001 - what it means depends on the button
                log.warning("form stopped", extra={"fields": {"error": type(exc).__name__}})
                if wire.pressed:  # it may have arrived: never sent again by itself
                    raise AdapterError("ambiguous", UNSURE) from None
                raise AdapterError(
                    "unavailable", "The form stopped working before it was sent.", transient=True
                ) from None
            finally:
                if showing is not None:
                    showing.cancel()
                    with contextlib.suppress(asyncio.CancelledError, Exception):
                        await showing
                await close()

    async def _complete(
        self,
        page: Any,
        wire: "Wire",
        scan: dict[str, Any],
        system: ats.Ats,
        key: str,
        values: dict[str, str],
        cv_text: str,
        cv_filename: str,
        progress: Progress | None,
        cv_file: bytes | None = None,
        ask: Ask | None = None,
    ) -> FormReceipt:
        """Fill the form screen by screen, check it, press the button, and wait for proof. A
        question that only appears along the way is answered when it does, and what the form refuses
        is corrected and tried again, as a person would."""

        async def say(kind: str, **data: Any) -> None:
            if progress is not None:
                await progress(kind, **data)

        cover = values.get("cover_letter", "")
        documents: list[dict[str, Any]] = []

        async def settle(controls: list[Control]) -> None:
            """Every required question here has an answer the form can take, or it stops."""
            values.update(resolve_values(controls, values))  # what is ours to answer honestly
            need = _unanswered(controls, values)
            if need and ask is not None:
                values.update(await ask(need))
                need = _unanswered(controls, values)
            if need:  # nobody has answered it: it is the candidate's, found before it is typed
                raise AdapterError(
                    "needs_input", "The form asks something that has not been answered.", need=need
                )

        async def fill(c: Control) -> dict[str, Any] | None:
            try:
                return await _fill(page, c, values, cv_text, cv_filename, cover, cv_file)
            except AdapterError as exc:
                # a cookie notice that came up while filling covers the box: accept it with the
                # mouse and try this one again
                if await dismiss_banner(page, say):
                    return await _fill(page, c, values, cv_text, cv_filename, cover, cv_file)
                if "no choice matching" not in exc.message:
                    raise
                # the list says it in its own words: choose the one that means the same
                options = c.options or await _open_choices(page, c)
                if ask is None or not options:
                    if c.required:
                        raise
                    return None
                got = await ask(
                    [_question(c, options, f'The answer on file is "{values[c.name]}"')]
                )
                if not got.get(c.name):
                    if c.required:
                        raise
                    return None
                values[c.name] = got[c.name]
                return await _fill(page, c, values, cv_text, cv_filename, cover, cv_file)

        async def put(c: Control) -> None:
            done = await fill(c)
            if done is None:
                return
            if done.get("document"):
                documents.append(done["document"])
                await say("document_uploaded", name=done["document"]["name"], role=c.name)
            else:
                await say("field_completed", field=c.name, label=c.label, field_kind=c.kind)

        step, seen = 1, set()
        while True:
            if step > 1 and await dismiss_banner(page, say):  # one may come up on any step
                scan = await page.evaluate(SCAN)
            if scan["captcha"]:
                raise AdapterError("human_check", "The form asks for a human check (CAPTCHA).")
            controls = controls_from(scan)
            digest = schema_from(controls, False).version
            if digest in seen:
                raise AdapterError("rejected", "The form did not move on to its next step.")
            seen.add(digest)
            if step == 1:
                await say("form_discovered", fields=len(controls), steps=1, provider=system.key)
            if (saw := getattr(progress, "saw", None)) is not None:
                await saw(step, schema_from(controls, False))  # the form as it really is
            await settle(controls)
            for c in controls:
                await put(c)
            met = {(c.name, c.ctl) for c in controls}
            for _ in range(MAX_REVEALS):  # an answer can open more questions ("If yes, ...")
                later = [
                    c
                    for c in controls_from(await page.evaluate(SCAN))
                    if (c.name, c.ctl) not in met and c.kind != "file"
                ]
                if not later:
                    break
                await settle(later)
                for c in later:
                    await put(c)
                    met.add((c.name, c.ctl))
                controls += later
            if await dismiss_banner(page, say):
                # it may have swallowed some of the answers: put every one in again (typing
                # replaces, ticked boxes stay ticked)
                for c in controls:
                    if c.kind != "file":
                        with contextlib.suppress(AdapterError):
                            await _fill(page, c, values, cv_text, cv_filename, cover, cv_file)
            if documents:  # the CV goes up on its own in many systems: let it finish
                with contextlib.suppress(Exception):
                    await page.wait_for_load_state("networkidle", timeout=6000)
            missing = await _required_left_empty(page)
            if missing:
                raise AdapterError(
                    "rejected", f"The form still needs '{missing[0]}', which cannot be filled."
                )
            if step < MAX_STEPS and await self._wants_next(page, system):
                await say("step_completed", step=step)
                await self._go_next(page, system)
                scan = await page.evaluate(SCAN)
                step += 1
                continue
            break
        await say("validated", steps=step)
        await dismiss_banner(page, say)  # one may have come up while the form was being filled
        for last in (False, False, True):
            try:
                receipt = await self._press_and_wait(page, wire, key, system, say)
                break
            except AdapterError as exc:
                # the page says what is wrong and is still there, so nothing was sent
                if last or not exc.refused or not await self._correct(page, values, ask, fill, say):
                    raise
        receipt.provider, receipt.steps, receipt.documents = system.key, step, documents
        return receipt

    async def _correct(
        self,
        page: Any,
        values: dict[str, str],
        ask: Ask | None,
        fill: Callable[[Control], Awaitable[dict[str, Any] | None]],
        say: Callable[..., Awaitable[None]],
    ) -> bool:
        """Read what the form refused and why, and answer those boxes again. True when something
        changed, so that pressing the button again is worth it."""
        await page.wait_for_timeout(400)
        controls = [c for c in controls_from(await page.evaluate(SCAN)) if c.kind != "file"]
        said = await page.evaluate(REFUSED, [c.selector for c in controls])
        wrong = [(c, str(m)) for c, m in zip(controls, said, strict=True) if m is not None]
        changed: list[Control] = []
        asking: list[dict[str, Any]] = []
        for c, why in wrong[:12]:
            old = values.get(c.name, "")
            if c.name == "phone" and old:
                other = other_phone(old)
                if other:
                    values[c.name] = other
                    changed.append(c)
                continue
            note = f'The form refused "{old}"' if old else "The form says this is needed"
            asking.append(_question(c, c.options, f"{note}: {why}" if why else note))
        if asking and ask is not None:
            got = await ask(asking)
            for c, _ in wrong:
                new = got.get(c.name, "")
                if new and new != values.get(c.name):
                    values[c.name] = new
                    changed.append(c)
        for c in changed:
            await fill(c)
            await say("answer_resolved", field=c.name, label=c.label, source="corrected")
        return bool(changed)

    async def _wants_next(self, page: Any, system: ats.Ats) -> bool:
        """A "Next" button with no submit button on this screen: the form has more screens."""
        if await _find_submit(page, system):
            return False
        return await _visible(page, _next_selector(system))

    async def _go_next(self, page: Any, system: ats.Ats) -> None:
        before = await page.evaluate("() => document.body.innerText.length")
        try:
            await page.locator(_next_selector(system)).first.click(timeout=8000)
        except Exception:  # noqa: BLE001 - nothing was sent: the step could not be taken
            raise AdapterError("rejected", "The form's next step could not be opened.") from None
        for _ in range(20):  # up to ~6 seconds for the next screen to be drawn
            await page.wait_for_timeout(300)
            try:
                if await page.evaluate("() => document.body.innerText.length") != before:
                    break
            except Exception:  # noqa: BLE001, S112 - the page is navigating: look again
                continue
        await page.wait_for_timeout(500)

    async def find_receipt(
        self, application_url: str, *, idempotency_key: str
    ) -> FormReceipt | None:
        """An employer's site cannot be asked "did you get this one?". Only what this process saw
        succeed is known; otherwise None, and the candidate is asked what happened."""
        return self.receipts.get(idempotency_key)

    async def _press_and_wait(
        self,
        page: Any,
        wire: "Wire",
        key: str,
        system: ats.Ats,
        say: Callable[..., Awaitable[None]],
    ) -> FormReceipt:
        """Press the button once and find out what became of it (judge.py). Raises `refused` only
        when it is certain that nothing arrived; anything unclear is "ambiguous" and is never
        pressed again."""
        first = await _read_state(page)
        if first is None:  # with nothing to compare with, no answer could be believed
            raise AdapterError("unavailable", "The form stopped answering.", transient=True)
        before, before_text = judge.page_from(first), str(first["text"])
        await say("submitting")  # from here on it can no longer be stopped: the page may have it
        wire.start()
        if not await self._press(page, wire, system):
            raise AdapterError("rejected", "The form's submit button could not be pressed.")
        waited, state = 0, first
        last = judge.Verdict(judge.UNKNOWN)
        while waited < SUBMIT_MS:
            await asyncio.sleep(0.5)
            waited += 500
            try:
                state = await asyncio.wait_for(page.evaluate(STATE), STATE_S)
            except TimeoutError:  # the page has frozen
                waited += int(STATE_S * 1000)
                continue
            except Exception:  # noqa: BLE001, S112 - the page is navigating: look again
                continue
            sent = wire.sent()
            # nothing has left the browser for a while: what the page shows now is its answer
            final = waited >= SUBMIT_MS or (waited >= QUIET_MS and not judge.writes(sent))
            got = judge.judge(before, judge.page_from(state), sent, final=final)
            if got.outcome == judge.CONFIRMED:
                ref = hashlib.sha256(key.encode()).hexdigest()[:12]
                return FormReceipt(
                    reference=f"browser-{ref}",
                    evidence=got.evidence,
                    page=await _picture(page, state, before_text),
                )
            # a page still changing can look like a refusal for a moment: it has to say it twice
            sure = (got.outcome == last.outcome and waited >= 1500) or waited >= SUBMIT_MS
            last = got
            if not sure:
                continue
            if got.outcome == judge.HUMAN_CHECK:
                code, words = _human(got)
                if got.clear:
                    wire.pressed = False
                raise await self._ended(page, state, before_text, code, words)
            if got.outcome == judge.REFUSED:
                wire.pressed = False
                raise await self._ended(
                    page,
                    state,
                    before_text,
                    "rejected",
                    f"The form did not accept it: {got.evidence[:160]}"
                    if got.evidence
                    else "The form refused the application as filled in.",
                    refused=True,
                )
        words = "The form did not show a confirmation in time."
        if last.why == "already":
            words = f"The employer's page says: {last.evidence[:160]}"
        raise await self._ended(page, state, before_text, "ambiguous", words)

    async def _press(self, page: Any, wire: "Wire", system: ats.Ats) -> bool:
        """Press the application's own submit button, once. False only when the press certainly
        never happened; when in doubt it did."""
        for _ in range(3):
            if not await _find_submit(page, system):
                await page.wait_for_timeout(700)
                continue
            try:  # waits for it to be on screen, still, uncovered and switched on
                await page.locator(SUBMIT_AT).first.click(timeout=8000, no_wait_after=True)
                wire.pressed = True
                return True
            except Exception as exc:  # noqa: BLE001 - covered or replaced, or pressed and gone?
                if "performing click action" in str(exc) or judge.writes(wire.sent()):
                    wire.pressed = True
                    return True
                await dismiss_banner(page)  # clear the way, look again
        try:  # something still lies over it: press the button itself, when it is switched on
            wire.pressed = bool(
                await page.locator(SUBMIT_AT).first.evaluate(
                    "el => { if (el.disabled || el.getAttribute('aria-disabled') === 'true')"
                    " return false; el.click(); return true; }",
                    timeout=3000,
                )
            )
        except Exception as exc:  # noqa: BLE001 - not there in time, or the page left on the press
            wire.pressed = "timeout" not in str(exc).lower() or bool(judge.writes(wire.sent()))
        return bool(wire.pressed)

    async def _ended(
        self,
        page: Any,
        state: dict[str, Any],
        before_text: str,
        code: str,
        message: str,
        refused: bool = False,
    ) -> AdapterError:
        err = AdapterError(code, message)
        err.refused = refused  # the form itself said no and is still open: it can be corrected
        err.page = await _picture(page, state, before_text)
        return err


UNSURE = "The page stopped answering after the button was pressed."
QUIET_MS = 15_000  # no request for this long after the press: the form is not sending anything


def _human(got: judge.Verdict) -> tuple[str, str]:
    """(code, words) for a page that wants a person after the press."""
    if got.why == "flagged":
        words = "The employer's site took this for an automated application."
    elif got.why == "code":
        words = "The employer's site asks for a code it sent you."
    else:
        words = "The form asks for a human check (CAPTCHA) before it sends."
    if not got.clear:
        return "ambiguous", words
    return ("flagged" if got.why == "flagged" else "human_check"), words


class Wire:
    """What the page sends, for the judge, and whether the button has been pressed."""

    def __init__(self, page: Any) -> None:
        self.pressed = False
        self._seen: list[tuple[Any, dict[str, Any]]] = []
        self._main = page.main_frame
        page.on("request", self._out)
        page.on("response", lambda r: self._answer(r.request, int(r.status)))
        page.on("requestfailed", lambda r: self._answer(r, 0))

    def start(self) -> None:
        self._seen.clear()

    def _out(self, req: Any) -> None:
        kind = "ping" if req.resource_type in ("ping", "cspviolationreport") else "fetch"
        with contextlib.suppress(Exception):  # a request from a service worker has no frame
            if req.is_navigation_request() and req.frame == self._main:
                kind = "document"
        self._seen.append((req, {"method": req.method, "url": req.url, "kind": kind}))
        del self._seen[:-400]

    def _answer(self, req: Any, status: int) -> None:
        for r, seen in self._seen:
            if r == req and not seen.get("status"):
                seen["status"] = status

    def sent(self) -> list[judge.Request]:
        return judge.requests_from([seen for _, seen in self._seen]) or []


async def _read_state(page: Any) -> dict[str, Any] | None:
    """The page before the press; None when it does not answer."""
    for _ in range(5):
        try:
            return dict(await asyncio.wait_for(page.evaluate(STATE), STATE_S))
        except Exception:  # noqa: BLE001 - the page is busy: look again
            await asyncio.sleep(0.5)
    return None


async def _settle(page: Any) -> dict[str, Any]:
    """Read the page once it has drawn its form."""
    with contextlib.suppress(Exception):
        await page.wait_for_selector("input, select, textarea", timeout=15_000)
    await page.wait_for_timeout(1500)
    return dict(await page.evaluate(SCAN))


async def _embedded_form(page: Any, scan: dict[str, Any]) -> str:
    """The address of the application form when the page shows it in a frame, as career pages do
    with their hiring system's form. "" when the page has its own, or no frame holds one."""
    if scan.get("upload") or len(scan["controls"]) >= 4:
        return ""
    best, most = "", 2
    for frame in page.frames[1:6]:
        if not frame.url.startswith(("https://", "http://127.0.0.1")) or CHECKS.search(frame.url):
            continue
        try:
            got = await frame.evaluate(SCAN)
        except Exception:  # noqa: BLE001, S112 - a frame that cannot be read is not the form
            continue
        n = len(got["controls"]) + (10 if got.get("upload") else 0)
        if n > most and _looks_like_application(got):
            best, most = frame.url, n
    return best


WATCH_EVERY = 1.5  # seconds between pictures while someone is looking on


async def _show(page: Any, watcher: Watcher) -> None:
    """Pictures of the page for the candidate watching it being filled in. Never disturbs it."""
    while True:
        with contextlib.suppress(Exception):
            if await watcher.wanted():
                await watcher.show(
                    await page.screenshot(type="jpeg", quality=40, scale="css", timeout=5000)
                )
        await asyncio.sleep(WATCH_EVERY)


async def _picture(page: Any, state: dict[str, Any], before_text: str) -> PagePicture:
    """The page as it is now: its new words and a small picture. Never raises."""
    old = {line.strip() for line in before_text.splitlines()}
    new = [x.strip() for x in str(state.get("text") or "").splitlines()]
    words = "\n".join(x for x in new if x and x not in old)[:1500]
    image = b""
    with contextlib.suppress(Exception):
        image = await page.screenshot(type="jpeg", quality=45, scale="css", timeout=6000)
    return PagePicture(
        str(state.get("url") or "")[:500], words, image if len(image) < 400_000 else b""
    )


async def _find_submit(page: Any, system: ats.Ats) -> str | None:
    """Mark the button that sends the application (submit_button.js). Its words, or None."""
    try:
        got = await page.evaluate(SUBMIT, [system.submit, GENERIC_SUBMIT])
    except Exception:  # noqa: BLE001 - the page is moving: not found now
        return None
    return str(got) if got else None


def _looks_like_application(scan: dict[str, Any]) -> bool:
    """On a site no system is known for: a CV upload, or at least a name and an email address."""
    if scan.get("upload"):
        return True
    names = {canonical(c["label"], c["key"]) for c in scan["controls"]}
    return "email" in names and bool(names & {"name", "first_name", "last_name"})


async def dismiss_banner(page: Any, say: Callable[..., Awaitable[None]] | None = None) -> int:
    """Accept a cookie notice over the page, with a real mouse click on its button as a person
    would, before anything else: it hides buttons and swallows clicks. Up to three in a row (some
    sites stack two). Returns how many were pressed; never raises, and never touches anything that
    is not a cookie notice (see banner.js)."""
    pressed = 0
    for _ in range(3):
        try:
            found = await page.evaluate(BANNER)
        except Exception:  # noqa: BLE001 - the page is busy or moving: nothing to accept now
            return pressed
        if not found:
            return pressed
        if say is not None:
            with contextlib.suppress(Exception):
                await say(
                    "step_completed", step=0, label=f"Accepting the cookie notice: {found['text']}"
                )
        button = page.locator(found["selector"]).first
        try:
            await button.click(timeout=4000)
        except Exception:  # noqa: BLE001 - covered or moving: press it by script instead
            try:
                await button.evaluate("el => el.click()")
            except Exception:  # noqa: BLE001
                return pressed
        pressed += 1
        await page.wait_for_timeout(700)  # it slides away, or a second one comes up
    return pressed


def _read_error(exc: Exception) -> AdapterError:
    text = str(exc).lower()
    if "timeout" in text:
        return AdapterError("unavailable", "The form took too long to load.", transient=True)
    return AdapterError("unavailable", "The form could not be opened.", transient=True)


GENERIC_SUBMIT = (
    "button[type=submit], input[type=submit], button:has-text('Submit'), button:has-text('Apply')"
)
GENERIC_NEXT = (
    "button:has-text('Next'), button:has-text('Continue'), input[type=button][value=Next], "
    "[role=button]:has-text('Next')"
)


def _submit_selector(system: ats.Ats) -> str:
    return ", ".join(x for x in (system.submit, GENERIC_SUBMIT) if x)


def _next_selector(system: ats.Ats) -> str:
    return ", ".join(x for x in (system.next, GENERIC_NEXT) if x)


async def _visible(page: Any, selector: str) -> bool:
    try:
        loc = page.locator(selector)
        return bool(await loc.count() > 0 and await loc.last.is_visible())
    except Exception:  # noqa: BLE001 - a selector this site does not support: not visible
        return False


def _question(c: Control, options: list[str], reason: str) -> dict[str, Any]:
    q: dict[str, Any] = {
        "kind": "declaration" if c.kind == "declaration" else "answer",
        "field": c.name,
        "question": f"{c.label} ({reason})",
        "reason": reason,
    }
    if options:
        q["options"] = list(options)
    return q


DIAL = ("234", "233", "254", "256", "255", "250", "251", "353", "351", "27", "20", "44", "49",
        "33", "31", "34", "39", "46", "61", "91", "1")  # fmt: skip


def other_phone(number: str) -> str:
    """The same telephone number the way it is written at home (+234 801... is 0801...), for a form
    that will not take the international one."""
    digits = re.sub(r"[^0-9+]", "", number)
    if not digits.startswith("+"):
        return ""
    for code in DIAL:
        if digits.startswith("+" + code):
            rest = digits[len(code) + 1 :].lstrip("0")
            return rest if code == "1" else "0" + rest
    return ""


def _unanswered(controls: list[Control], values: dict[str, str]) -> list[dict[str, Any]]:
    """Required questions on this screen with no answer: what only the candidate can supply."""
    need: list[dict[str, Any]] = []
    for c in controls:
        if not c.required or c.kind in ("file", "captcha") or values.get(c.name):
            continue
        item: dict[str, Any] = {
            "kind": "declaration" if c.kind == "declaration" else "answer",
            "field": c.name,
            "question": c.label,
            "reason": "The form asks this and you have not answered it yet.",
        }
        if c.options:
            item["options"] = list(c.options)
        need.append(item)
    return need


async def _required_left_empty(page: Any) -> list[str]:
    try:
        return [str(x) for x in await page.evaluate(VALIDATE)]
    except Exception:  # noqa: BLE001 - a page we cannot check says nothing; the site's own checks do
        return []


def _iso_date(value: str) -> str:
    """A date as the browser's date box wants it (yyyy-mm-dd), from the usual written forms."""
    v = value.strip()
    if re.fullmatch(r"\d{4}-\d{2}-\d{2}", v):
        return v
    from datetime import datetime

    for fmt in ("%d/%m/%Y", "%d-%m-%Y", "%d %B %Y", "%B %d, %Y", "%d %b %Y", "%b %d, %Y"):
        try:
            return datetime.strptime(v, fmt).strftime("%Y-%m-%d")
        except ValueError:
            continue
    return v


SOON = re.compile(r"immediate|right away|straight away|\bnow\b|\basap\b|as soon as", re.I)
WORDS = {"one": 1, "two": 2, "three": 3, "four": 4, "six": 6, "a": 1}


def a_date(value: str, today: date) -> str:
    """A date (yyyy-mm-dd) for a box that takes only a date: the date in the answer, or the notice
    period counted from today ("two weeks", "immediately"). "" when the answer is not one."""
    iso = _iso_date(value)
    if re.fullmatch(r"\d{4}-\d{2}-\d{2}", iso):
        return iso
    if SOON.search(value):
        return today.isoformat()
    m = re.search(r"\b(\d{1,3}|one|two|three|four|six|a)\s*(day|week|month)", value, re.I)
    if not m:
        return ""
    n = WORDS.get(m.group(1).lower()) or int(m.group(1))
    days = {"day": 1, "week": 7, "month": 30}[m.group(2).lower()] * n
    return (today + timedelta(days=days)).isoformat()


async def _type_date(page: Any, box: Any, iso: str) -> bool:
    """Put a date in a text box with a calendar behind it. The box says what it took: a date it did
    not keep is tried in the other common way of writing it."""
    y, m, d = iso.split("-")
    for text in (f"{m}/{d}/{y}", iso, f"{d}/{m}/{y}" if int(d) > 12 else ""):
        if not text:
            continue
        await box.click(timeout=5000)
        await box.fill("")
        await box.type(text, delay=20)
        await page.keyboard.press("Enter")
        await page.keyboard.press("Escape")
        await box.evaluate("el => el.blur()")
        await page.wait_for_timeout(250)
        if (await box.input_value()).strip():
            return True
    return False


async def _open_choices(page: Any, c: Control) -> list[str]:
    """Open a script-drawn dropdown, read what it offers, close it. Long lists are not kept."""
    try:
        box = page.locator(c.selector).first
        await box.click(timeout=3000)
        await page.wait_for_timeout(300)
        texts = await page.locator(OPTIONS).all_inner_texts()
        await page.keyboard.press("Escape")
        texts = [t.strip() for t in texts if t.strip()]
        return texts[:MAX_OPTIONS] if len(texts) <= 400 else []
    except Exception:  # noqa: BLE001 - not every dropdown opens on a click
        return []


async def _fill(
    page: Any,
    c: Control,
    values: dict[str, str],
    cv_text: str,
    cv_filename: str,
    cover: str,
    cv_file: bytes | None = None,
) -> dict[str, Any] | None:
    """Put the answer for one control on the form. A control with no answer is left alone (None);
    a document gives its name, size and checksum back for the receipt."""
    if c.kind == "file":
        if c.name == "resume" or c.name == "cv":
            # the file the candidate uploaded, exactly as it is
            data, name = cv_file or cvfile.render_pdf(cv_text), cv_filename
        elif c.name == "cover_letter" and cover:
            data, name = cvfile.render_letter(cover), "Cover letter.pdf"
        else:
            return None
        if len(data) > MAX_DOCUMENT_BYTES:
            raise AdapterError("rejected", f"'{name}' is too large to upload.")
        await page.locator(c.selector).first.set_input_files(
            {"name": name, "mimeType": "application/pdf", "buffer": data}
        )
        return {
            "document": {
                "name": name,
                "bytes": len(data),
                "sha256": hashlib.sha256(data).hexdigest(),
            }
        }
    value = values.get(c.name)
    if value is None or value == "":
        return None
    where = page.locator(c.selector)
    try:
        if c.ctl == "text":
            if c.itype in ("date", "datetext"):
                value = a_date(value, date.today())
                if not value:
                    raise AdapterError("rejected", f"'{c.label}' needs a date.")
                if c.itype == "datetext":
                    if not await _type_date(page, where.first, value):
                        raise AdapterError("rejected", f"'{c.label}' needs a date.")
                    return {}
            elif c.itype == "number":
                value = re.sub(r"[^0-9.\-]", "", value)
            await where.first.fill(value, timeout=8000)
        elif c.ctl == "select":
            i = pick(c.options, value)
            if i is None:
                raise AdapterError("rejected", f"'{c.label}' has no choice matching your answer.")
            await where.first.select_option(label=c.options[i], timeout=8000)
        elif c.ctl == "combo":
            await _choose_in_combo(page, where.first, c, value)
        elif c.ctl == "single":
            if norm(value) in ("yes", "true", "agree", "i agree", "accept", "i accept", "1"):
                await where.first.check(timeout=8000)
        elif c.ctl == "buttons":
            i = pick(c.options, value)
            if i is None:
                raise AdapterError("rejected", f"'{c.label}' has no choice matching your answer.")
            label = re.compile(rf"^\s*{re.escape(c.options[i])}\s*$")
            await where.filter(has_text=label).first.click(timeout=8000)
        elif c.ctl == "group":
            wanted = [v.strip() for v in value.split(";")] if c.multi else [value]
            for w in wanted:
                i = pick(c.options, w)
                if i is None:
                    raise AdapterError(
                        "rejected", f"'{c.label}' has no choice matching your answer."
                    )
                await where.nth(i).check(timeout=8000, force=True)
    except AdapterError:
        raise
    except Exception:  # noqa: BLE001 - the page did not take the answer: nothing was sent
        raise AdapterError("rejected", f"'{c.label}' could not be filled in.") from None
    return {}


def pick_place(options: list[str], wanted: str) -> int | None:
    """The place in a list that is the one meant: the same city, and the same country when both say
    one ("Lagos, Nigeria" is "Lagos, Lagos, Nigeria"; "Paris, France" is never "Paris, Texas")."""
    parts = [norm(p) for p in wanted.split(",") if norm(p)]
    if not parts:
        return None
    for i, o in enumerate(options):
        have = [norm(p) for p in o.split(",") if norm(p)]
        if have and have[0] == parts[0] and (len(parts) == 1 or parts[-1] in have[1:]):
            return i
    return None


async def _listed(page: Any, tries: int = 10) -> list[str]:
    """The choices a script-drawn list shows, waited for: some ask a server for them."""
    texts: list[str] = []
    for _ in range(tries):
        await page.wait_for_timeout(250)
        texts = [t.strip() for t in await page.locator(OPTIONS).all_inner_texts()]
        if any(texts) and not all(re.search(r"loading|searching", t, re.I) for t in texts if t):
            return texts
    return texts


async def _choose_in_combo(page: Any, box: Any, c: Control, value: str) -> None:
    """A dropdown drawn by script: open it, type the answer, take the option that matches. A place
    is looked for by its city; an answer the list does not find by typing is looked for in the whole
    list."""
    place = c.name in ("location", "country") or bool(
        re.search(r"\b(city|location)\b", c.label, re.I)
    )
    tries = [value]
    if place and "," in value:
        tries.append(value.split(",", 1)[0])
    tries.append("")
    for text in tries:
        await box.click(timeout=5000)
        await box.fill("")
        if text:
            await box.type(text[:60], delay=20)
        texts = await _listed(page)
        i = pick(texts, value)
        if i is None and place:
            i = pick_place(texts, value)
        if i is not None:
            await page.locator(OPTIONS).nth(i).click(timeout=5000)
            return
    await page.keyboard.press("Escape")
    raise AdapterError("rejected", f"'{c.label}' has no choice matching your answer.")
