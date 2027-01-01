"""Puts answers on an employer's form and reads them back: the hands and the eyes of browserform.py.

Every wait here is for something real (the page stopped drawing, a list came, a file went up), with
an upper limit; none is a fixed pause. What was put in a box is remembered as a "want", and just
before the application is sent the page is read again (verify_form.js) and compared with it: a box
that holds something else is filled once more, and if the page still will not keep the answer the
application is not sent."""

from __future__ import annotations

import asyncio
import base64
import contextlib
import re
import time
import unicodedata
import weakref
from datetime import date
from pathlib import Path
from typing import Any

from app.autoapply import browserform as bf
from app.autoapply import cvfile, ways
from app.autoapply.adapters import AdapterError

HERE = Path(__file__)
VERIFY = HERE.with_name("verify_form.js").read_text()
CHOICES = HERE.with_name("choices.js").read_text()
SETTLE = HERE.with_name("settle_form.js").read_text()

READY_S = 15.0  # the longest wait for a page to draw its form
UPLOAD_S = 40.0  # the longest wait for a file to go up
AWAKE_S = 12.0  # the longest wait for a page's file box to be able to take one
LONG = 400  # screens of a long list looked through
MIME = {
    "pdf": "application/pdf",
    "docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "doc": "application/msword",
    "rtf": "application/rtf",
    "txt": "text/plain",
}
# Agreeing to be contacted about other things is the person's own choice: left unticked.
MARKETING = re.compile(
    r"(future|other|similar) (\w+ )?(job|role|opportunit|position|opening|vacanc|career)"
    r"|newsletter|marketing|talent (pool|community|network)|job alerts?|promotion"
    r"|(keep|retain|store|hold) (my|your) (\w+ )?(data|details|information|application|cv|resume)"
    r"[^.]{0,60}(month|year|future|longer)",
    re.I,
)
UPLOADISH = re.compile(r"upload|file|attach|resume|\bcv\b|document|s3[.-]|storage", re.I)


# ---------------------------------------------------------------------- waiting for real things


class Traffic:
    """What the page is still asking its servers for, and uploads that were refused."""

    def __init__(self, page: Any) -> None:
        self.open: dict[Any, float] = {}
        self.refused: list[float] = []
        page.on("request", self._began)
        page.on("requestfinished", self._done)
        page.on("requestfailed", self._lost)
        page.on("response", self._said)

    def _began(self, req: Any) -> None:
        if req.resource_type in ("xhr", "fetch", "script", "document", "stylesheet"):
            self.open[req] = time.monotonic()

    def _done(self, req: Any) -> None:
        self.open.pop(req, None)

    def _lost(self, req: Any) -> None:
        self.open.pop(req, None)
        if self._file(req):
            self.refused.append(time.monotonic())

    def _said(self, resp: Any) -> None:
        if resp.status >= 400 and self._file(resp.request):
            self.refused.append(time.monotonic())

    @staticmethod
    def _file(req: Any) -> bool:
        if req.method not in ("POST", "PUT", "PATCH"):
            return False
        kind = str(req.headers.get("content-type", ""))
        return bool(UPLOADISH.search(req.url)) or "multipart" in kind or "octet-stream" in kind

    def busy(self, kinds: tuple[str, ...] = (), oldest: float = 8.0) -> bool:
        """Something is on its way. A request open for longer (a live channel) does not count."""
        now = time.monotonic()
        return any(
            now - at < oldest and (not kinds or r.resource_type in kinds)
            for r, at in self.open.items()
        )


_TRAFFIC: weakref.WeakKeyDictionary[Any, Traffic] = weakref.WeakKeyDictionary()


def watch(page: Any) -> None:
    _TRAFFIC[page] = Traffic(page)


def traffic(page: Any) -> Traffic | None:
    return _TRAFFIC.get(getattr(page, "outer", page))


def _busy(page: Any, *kinds: str, oldest: float = 8.0) -> bool:
    t = traffic(page)
    return bool(t and t.busy(kinds, oldest))


async def quiet(page: Any, ms: int = 120, most: int = 1500) -> dict[str, Any]:
    """Until the page has stopped changing. Never raises."""
    try:
        return dict(await page.evaluate(SETTLE, {"quiet": ms, "max": most}))
    except Exception:  # noqa: BLE001 - the page is on its way somewhere else
        await asyncio.sleep(0.1)
        return {}


async def ready(page: Any) -> None:
    """Until the page has drawn its form: boxes on it, nothing loading, nothing changing. A page
    that has settled without any (a job advert with an Apply button) is not waited for longer."""
    began = time.monotonic()
    first = still = 0.0
    while time.monotonic() - began < READY_S:
        s = await quiet(page, 200, 1200)
        now = time.monotonic()
        calm = bool(s) and not s["loading"] and s["ready"] != "loading"
        calm = calm and not _busy(page, "xhr", "fetch", "script", "document", oldest=4.0)
        if s.get("controls"):
            first = first or now
            if calm or now - first > 2.5:
                return
        elif calm and s["ready"] == "complete" and (s["said"] > 40 or s["frames"]):
            still = still or now
            if now - still > 1.2:
                return
        else:
            still = 0.0


class Surface:
    """A form that lives in a frame which cannot be opened by itself: read and filled where it is,
    with the page's own keyboard and picture."""

    OUTER = ("keyboard", "mouse", "screenshot", "frames", "main_frame", "expect_file_chooser", "on")

    def __init__(self, page: Any, frame: Any) -> None:
        self.outer, self.frame = page, frame

    def __getattr__(self, name: str) -> Any:
        return getattr(self.outer if name in self.OUTER else self.frame, name)


# ---------------------------------------------------------------------- words, dates, lengths


def cut(text: str, most: int | None, words: int | None) -> str:
    """The text within what the box takes, ending at a sentence, or else at a word."""
    if words and len(text.split()) > words:
        text = " ".join(text.split()[:words])
        ends = [m.end() for m in re.finditer(r"[.!?](?=\s|$)", text)]
        if ends and ends[-1] > len(text) * 0.6:
            text = text[: ends[-1]]
    if most and len(text) > most:
        text = text[:most]
        ends = [m.end() for m in re.finditer(r"[.!?](?=\s|$)", text)]
        if ends and ends[-1] > most * 0.6:
            return text[: ends[-1]]
        text = text.rsplit(None, 1)[0].rstrip(" ,;:-") if " " in text else text
    return text


def month_year(value: str) -> str:
    """yyyy-mm-01 for an answer that names only a month ("March 2021", "03/2021", "2021-03")."""
    v = value.strip()
    if m := re.fullmatch(r"(\d{4})[-/.](\d{1,2})", v):
        y, mo = int(m[1]), int(m[2])
    elif m := re.fullmatch(r"(\d{1,2})[-/. ](\d{4})", v):
        y, mo = int(m[2]), int(m[1])
    elif m := re.fullmatch(r"([^\W\d]{3,})\.?,?\s+(\d{4})", v):
        y, mo = int(m[2]), month_of(m[1])
    else:
        return ""
    return f"{y:04d}-{mo:02d}-01" if 1 <= mo <= 12 else ""


# How the twelve months begin in the languages forms are met in.
MONTHS = (
    ("jan", "ene", "gen", "sty"),
    ("feb", "fév", "fev", "lut"),
    ("mar", "mär", "maa", "mrz"),
    ("apr", "avr", "abr", "kwi"),
    ("may", "mai", "mag", "mei", "maj"),
    ("jun", "juin", "giu", "cze"),
    ("jul", "juil", "lug", "lip"),
    ("aug", "aoû", "aou", "ago", "sie"),
    ("sep", "set", "wrz"),
    ("oct", "okt", "out", "ott", "paź"),
    ("nov", "lis"),
    ("dec", "déc", "dez", "dic", "gru"),
)


def month_of(word: str) -> int:
    w = word.lower()
    for i, starts in enumerate(MONTHS):
        if w.startswith(starts):
            return i + 1
    return 0


def read_date(text: str, order: str) -> str:
    """The date a box shows, as yyyy-mm-dd: its own pattern first, then words. "" when unsure."""
    t = text.strip()
    nums = [int(n) for n in re.findall(r"\d+", t)]
    word = next((month_of(w) for w in re.findall(r"[^\W\d]{3,}", t) if month_of(w)), 0)
    y = next((n for n in nums if n > 31), 0)
    rest = [n for n in nums if n != y]
    if word:
        d = rest[0] if rest else 1
        return f"{y:04d}-{word:02d}-{d:02d}" if y else ""
    if len(nums) == 2 and y:
        return f"{y:04d}-{rest[0]:02d}-01"
    if len(nums) != 3:
        return ""
    if nums[0] > 31:
        y, m, d = nums
    else:
        a, b, y = nums
        y += 2000 if y < 100 else 0
        m, d = (b, a) if order == "dmy" else (a, b)
    return f"{y:04d}-{m:02d}-{d:02d}"


def date_orders(c: bf.Control, lang: str) -> list[tuple[str, str]]:
    """The ways to write a date into this box, likeliest first: the page's own pattern, else how
    the page's language writes dates, else the month first, as the systems met here do."""
    if c.order:
        return [(c.order, c.sep or "/")]
    low = (lang or "").lower()
    day_first = [("dmy", "." if low[:2] in ("de", "pl", "cs", "da", "fi", "nb", "no") else "/")]
    if low and not low.startswith("en") or low in ("en-gb", "en-au", "en-ie", "en-nz", "en-za"):
        return [*day_first, ("ymd", "-")]
    return [("mdy", "/"), ("ymd", "-"), ("dmy", "/")]


def written(iso: str, order: str, sep: str) -> str:
    y, m, d = iso.split("-")
    return sep.join({"y": y, "m": m, "d": d}[x] for x in order)


def shortlist(options: list[str], wanted: str, most: int = 80) -> list[str]:
    """The choices worth showing to a person or a model: all of a short list; of a long one the
    ones nearest to the answer, in the list's own order."""
    if len(options) <= most:
        return options
    w = set(bf.norm(wanted).split())
    heads = {x[:4] for x in w if len(x) > 3}

    def near(o: str) -> int:
        n = bf.norm(o).split()
        return 3 * len(w & set(n)) + len(heads & {x[:4] for x in n})

    best = sorted(range(len(options)), key=lambda i: (-near(options[i]), i))[:most]
    return [options[i] for i in sorted(best)]


# The country of a telephone number, for the little list of codes beside its box.
CODES = {
    "234": "Nigeria", "233": "Ghana", "254": "Kenya", "256": "Uganda", "255": "Tanzania",
    "250": "Rwanda", "251": "Ethiopia", "27": "South Africa", "20": "Egypt", "212": "Morocco",
    "237": "Cameroon", "221": "Senegal", "260": "Zambia", "263": "Zimbabwe", "44": "United Kingdom",
    "353": "Ireland", "351": "Portugal", "49": "Germany", "33": "France", "31": "Netherlands",
    "34": "Spain", "39": "Italy", "46": "Sweden", "47": "Norway", "45": "Denmark", "43": "Austria",
    "32": "Belgium", "41": "Switzerland", "48": "Poland", "61": "Australia", "91": "India",
    "971": "United Arab Emirates", "55": "Brazil", "1": "United States",
}  # fmt: skip


def dial_code(number: str) -> str:
    digits = re.sub(r"[^0-9+]", "", number or "")
    if not digits.startswith("+"):
        return ""
    return next((digits[1 : 1 + n] for n in (3, 2, 1) if digits[1 : 1 + n] in CODES), "")


def dial_choice(options: list[str], number: str, country: str) -> int | None:
    """Which country code to choose for this telephone number."""
    code = dial_code(number)
    name = CODES.get(code, "") if code and code != "1" else country or CODES.get(code, "")
    if code:
        same = [i for i, o in enumerate(options) if re.search(rf"\+\s?{code}(?!\d)", o)]
        named = [i for i in same if name and bf.norm(name) in bf.norm(options[i])]
        if named or same:
            return (named or same)[0]
    return bf.pick(options, name) if name else None


# ---------------------------------------------------------------------- lists drawn by script


async def _look(page: Any, c: bf.Control, scroll: str = "") -> dict[str, Any]:
    try:
        return dict(await page.evaluate(CHOICES, {"selector": c.selector, "scroll": scroll}))
    except Exception:  # noqa: BLE001 - the page is busy: nothing listed now
        return {"options": [], "busy": True, "more": False, "open": False, "scrolls": False}


async def _wait_list(page: Any, c: bf.Control, most: float, match: Any = None) -> list[str]:
    """The choices the list shows once it has them (some ask a server). `match` ends the wait as
    soon as the very answer is there."""
    end = time.monotonic() + most
    last: list[str] | None = None
    since = time.monotonic()
    while True:
        got = await _look(page, c)
        options = [str(o) for o in got["options"]]
        if match is not None and match(options):
            return options
        now = time.monotonic()
        if options != last:
            last, since = options, now
        waiting = got["busy"] or _busy(page, "xhr", "fetch", oldest=4.0)
        if got.get("none") and not waiting and now - since > 0.6:
            return options
        if options and not waiting and now - since > (0.35 if match is not None else 0.12):
            return options
        if now > end or (not options and not waiting and now - since > most * 0.6):
            return options
        await asyncio.sleep(0.05)


async def _by_arrow(page: Any, c: bf.Control, most: float, match: Any = None) -> list[str]:
    """A box that shows its list only when typed in, or when the small arrow beside it is pressed:
    press the arrow. [] when it has none."""
    if c.itype == "listbox" or not (await _look(page, c, "arrow")).get("arrow"):
        return []
    await page.locator("[data-im-arrow]").first.click(timeout=2000)
    return await _wait_list(page, c, most, match)


async def _press_choice(page: Any, i: int) -> None:
    one = page.locator(f'[data-im-opt="{i}"]').first
    if ways.NOW.get() == "mouse":
        await one.click(timeout=1500)
        return
    # a drawn choice seldom takes the keyboard: the page's own script is told instead
    was = ways.NOW.set("script")
    try:
        await ways.press(one, 1500)
    finally:
        ways.NOW.reset(was)


async def _whole_list(page: Any, c: bf.Control, match: Any = None) -> tuple[list[str], int | None]:
    """Every choice of a list that draws only a part of itself, looking further down it."""
    seen: list[str] = []
    if not (await _look(page, c, "top"))["scrolls"]:  # all of it is on screen
        options = [str(o) for o in (await _look(page, c))["options"]]
        return options, match(options) if match is not None else None
    end = time.monotonic() + 15
    for _ in range(LONG):
        if time.monotonic() > end:
            break
        await asyncio.sleep(0.02)
        options = [str(o) for o in (await _look(page, c))["options"]]
        if match is not None and (i := match(options)) is not None:
            return options, i
        fresh = [o for o in options if o not in seen]
        seen += fresh
        moved = await _look(page, c, "on")
        if not fresh and not moved["more"]:
            break
    return seen, None


async def open_choices(page: Any, c: bf.Control) -> list[str]:
    """Open a list drawn by script, read all it offers, close it. [] when it says nothing until
    something is typed."""
    try:
        box = page.locator(c.selector).first
        if c.itype != "listbox":
            await box.click(timeout=3000)
        options = await _wait_list(page, c, 1.5) or await _by_arrow(page, c, 1.0)
        if options:
            more, _ = await _whole_list(page, c)
            options = more if len(more) > len(options) else options
        if c.itype != "listbox":
            await page.keyboard.press("Escape")
            await box.evaluate("el => el.blur()")
        return options
    except Exception:  # noqa: BLE001 - not every list opens on a click
        return []


async def _search_box(page: Any, box: Any) -> Any:
    """The box to type in: the control itself, or the search box its list opened with."""
    if await box.evaluate("el => el.tagName === 'INPUT'"):
        return None if await box.evaluate("el => el.readOnly") else box
    typed = page.locator("input:focus")
    return typed.first if await typed.count() else None


class ShowedNothing(AdapterError):
    """The list was opened and drew no choices."""


async def choose(page: Any, c: bf.Control, value: str, country: str = "", dial: str = "") -> str:
    """Choose the answer in a list drawn by script and give the words of the choice. A list that
    closes or draws itself again under the pointer is opened again."""
    for _ in range(2):
        try:
            return await _choose(page, c, value, country, dial)
        except ShowedNothing:
            continue  # slow to draw: that says nothing about the answer
        except AdapterError:
            raise
        except Exception:  # noqa: BLE001, S112 - it moved away: once more
            continue
    return await _choose(page, c, value, country, dial)


async def _choose(page: Any, c: bf.Control, value: str, country: str, dial: str) -> str:
    """Choose the answer in a list drawn by script and give the words of the choice. Raises when no
    choice is the answer."""
    box = page.locator(c.selector).first
    place = c.name in ("location", "country") or bool(
        re.search(r"\b(city|location|ort|ville|ciudad)\b", c.label, re.I)
    )

    def exact(options: list[str]) -> int | None:
        w = bf.norm(value)
        return next((i for i, o in enumerate(options) if w and bf.norm(o) == w), None)

    def match(options: list[str]) -> int | None:
        if dial:
            return dial_choice(options, dial, country)
        i = exact(options)
        if i is None and place:
            if "," not in value and country and c.name != "country":
                i = bf.pick_place(options, f"{value}, {country}")
            if i is None:
                i = bf.pick_place(options, value)
        return bf.pick(options, value) if i is None else i

    if c.itype == "listbox":  # its choices are on the page already
        options, i = await _whole_list(page, c, match)
        if i is None:
            raise AdapterError("rejected", f"'{c.label}' has no choice matching your answer.")
        await _press_choice(page, i)
        return options[i]

    # most lists show all they have when opened: nothing has to be typed to find the answer there
    await ways.press(box, 4000)
    options = await _wait_list(page, c, 0.5, lambda o: exact(o) is not None)
    if not options and not place and not dial:
        options = await _by_arrow(page, c, 0.8, lambda o: exact(o) is not None)
        if options:  # all it has: nothing is typed to narrow it down
            options, i = await _whole_list(page, c, match)
            if i is not None:
                await _press_choice(page, i)
                return options[i]
    i = dial_choice(options, dial, country) if dial else exact(options)
    if i is None and not dial and not place:
        w = f" {bf.norm(value)} "
        i = next((i for i, o in enumerate(options) if w.strip() and w in f" {bf.norm(o)} "), None)
    if i is not None:
        await _press_choice(page, i)
        return options[i]
    tries = ["", CODES.get(dial_code(dial), country)] if dial else [value]
    if not dial and place and "," in value:
        tries.append(value.split(",", 1)[0])
    if not dial:
        tries.append("")
    for text in tries:
        if not (await _look(page, c))["open"]:  # pressing an open one would close it
            await ways.press(box, 5000)
        search = await _search_box(page, box)
        if text and search is None:
            continue  # nothing to type in: the whole list is looked through below
        if search is not None:
            if await search.input_value():
                await search.fill("")
            if text:
                await search.press_sequentially(text[:60], delay=4, timeout=8000)
        options = await _wait_list(page, c, 5.0 if text else 2.5, lambda o: exact(o) is not None)
        if not options and not text:
            options = await _by_arrow(page, c, 1.0)
        i = match(options)
        if i is None and not text:
            options, i = await _whole_list(page, c, match)
        if i is not None:
            await _press_choice(page, i)
            return options[i]
    await page.keyboard.press("Escape")
    kind = AdapterError if options else ShowedNothing
    raise kind("rejected", f"'{c.label}' has no choice matching your answer.")


# ---------------------------------------------------------------------- one box at a time


def _no_choice(c: bf.Control) -> AdapterError:
    return AdapterError("rejected", f"'{c.label}' has no choice matching your answer.")


async def _set_select(page: Any, selector: str, text: str, hidden: bool = False) -> None:
    where = page.locator(selector).first
    i = await where.evaluate(
        "(el, t) => [...el.options].findIndex(o => o.text.replace(/\\s+/g, ' ').trim() === t)", text
    )
    await where.select_option(index=i, timeout=8000, force=hidden)


async def _type_text(page: Any, where: Any, value: str, slowly: bool) -> None:
    if not await where.is_editable(timeout=8000):
        raise ValueError("read only")
    if not slowly:
        await where.fill(value, timeout=8000)
        return
    # the page changed what was put in at once: this time key by key, as a person would
    await where.click(timeout=5000)
    await where.fill("", timeout=5000)
    await where.press_sequentially(value[:400], delay=8, timeout=15000)
    if len(value) > 400:
        await page.keyboard.insert_text(value[400:])
    await where.evaluate("el => el.blur()")


async def _tick(page: Any, where: Any, off: bool = False) -> None:
    """Tick a box or a circle, also one drawn by the page over a hidden input."""
    if await where.evaluate("el => el.tagName !== 'INPUT'"):  # drawn: pressing it turns it over
        if await where.evaluate("el => el.getAttribute('aria-checked') === 'true'") == off:
            await ways.press(where)
        return
    if await where.is_checked() != off:
        return
    try:
        await where.set_checked(not off, timeout=3000)
    except Exception:  # noqa: BLE001 - hidden behind its label, or covered by its own drawing
        with contextlib.suppress(Exception):
            await where.set_checked(not off, timeout=2000, force=True)
        if await where.is_checked() == off:
            await where.evaluate("el => ((el.labels && el.labels[0]) || el).click()")


async def _put_date(page: Any, c: bf.Control, value: str, lang: str) -> dict[str, Any]:
    monthly = c.order in ("my", "ym") or c.itype == "month"
    iso = (month_year(value) if monthly else "") or bf.a_date(value, date.today())
    if not iso and (m := month_year(value)):
        iso = m
    if not iso:
        raise AdapterError("rejected", f"'{c.label}' needs a date.")
    want = {"kind": "date", "iso": iso, "monthly": monthly, "order": c.order}
    where = page.locator(c.selector).first
    if c.itype == "date":
        await where.fill(iso, timeout=8000)
        return want
    if c.itype == "month":
        await where.fill(iso[:7], timeout=8000)
        return want
    if c.itype == "dateparts":
        parts = {"y": iso[:4], "m": iso[5:7], "d": iso[8:10]}
        for p in c.parts:
            v, sub = parts[p["part"]], page.locator(p["selector"]).first
            if p["ctl"] == "text":
                await sub.fill(v)
                continue
            options = [str(o) for o in p["options"]]
            one = bf.Control(c.name, c.label, "choice", False, p["selector"], p["ctl"])
            one.itype = str(p["type"] or "")
            if not options:
                options = await open_choices(page, one)

            def fits(o: str, part: str = p["part"], v: str = v) -> bool:
                n = re.findall(r"\d+", o)
                return bool(n) and int(n[0]) == int(v) or (part == "m" and month_of(o) == int(v))

            hit = next((o for o in options if fits(o)), None)
            if hit is None:
                raise _no_choice(c)
            if p["ctl"] == "select":
                await _set_select(page, p["selector"], hit)
            else:
                await choose(page, one, hit)
        want["monthly"] = "d" not in {p["part"] for p in c.parts}
        return want
    for order, sep in date_orders(c, lang):
        text = written(iso, order, sep)
        await where.click(timeout=5000)
        await where.fill("", timeout=5000)
        await where.press_sequentially(text, delay=8, timeout=8000)
        # moving on is what makes a calendar take the date. Never Enter: it can send the form
        await page.keyboard.press("Tab")
        await page.keyboard.press("Escape")
        await quiet(page, 80, 400)
        kept = (await where.input_value(timeout=5000)).strip()
        if kept and (kept == text or read_date(kept, order) == iso):
            want["order"] = order
            return want
    raise AdapterError("rejected", f"'{c.label}' needs a date.")


async def _put_slider(page: Any, where: Any, value: str) -> None:
    n = re.search(r"-?\d+(\.\d+)?", value)
    if not n:
        raise ValueError(value)
    target = float(n.group(0))
    await where.focus(timeout=5000)
    await page.keyboard.press("Home")
    for _ in range(200):
        now = float(await where.get_attribute("aria-valuenow", timeout=5000) or 0)
        if now >= target:
            return
        await page.keyboard.press("ArrowRight")


async def _put_suggested(
    page: Any, c: bf.Control, where: Any, value: str, country: str
) -> dict[str, Any]:
    """A plain box that offers answers as they are typed, and often keeps only one of those."""
    tries = [value] + ([value.split(",", 1)[0]] if "," in value else [])
    for text in tries:
        await where.click(timeout=5000)
        await where.fill("", timeout=5000)
        await where.press_sequentially(text[:60], delay=4, timeout=8000)
        options = await _wait_list(page, c, 2.0)
        i = None
        if "," not in value and country:
            i = bf.pick_place(options, f"{value}, {country}")
        for find in (bf.pick_place, bf.pick):
            i = find(options, value) if i is None else i
        if i is not None:
            await _press_choice(page, i)
            await quiet(page, 80, 500)
            return {"kind": "place", "text": options[i], "said": value}
    await where.fill(value)
    await where.evaluate("el => el.blur()")
    return {"kind": "place", "text": value, "said": value}


async def put(
    page: Any,
    c: bf.Control,
    value: str,
    values: dict[str, str],
    lang: str = "",
    again: bool = False,
    dialled: bool = False,
) -> dict[str, Any]:
    """Put one answer on the form with real input events. Gives what the page should now hold."""
    where = page.locator(c.selector)
    country = values.get("country", "")
    if c.itype in ("date", "datetext", "dateparts", "month"):
        return await _put_date(page, c, value, lang)
    if c.ctl == "rich":
        value = cut(value, c.maxlength, c.maxwords)
        if c.itype == "richframe":
            await page.frame_locator(c.selector).locator("body").fill(value, timeout=8000)
        else:
            await where.first.fill(value, timeout=8000)
        return {"kind": "text", "text": value}
    if c.ctl == "text":
        if c.itype == "slider":
            await _put_slider(page, where.first, value)
            return {"kind": "number", "text": value}
        if c.itype == "suggest":
            return await _put_suggested(page, c, where.first, value, country)
        if c.itype in ("number", "range"):
            value = re.sub(r"[^0-9.\-]", "", value)
            await _type_text(page, where.first, value, again and c.itype == "number")
            return {"kind": "number", "text": value}
        if c.itype == "tel" or c.name == "phone":
            if dialled and dial_code(value):  # its country is chosen beside it
                value = re.sub(r"\D", "", value)[len(dial_code(value)) :].lstrip("0")
            if c.maxlength and len(value) > c.maxlength:
                value = bf.other_phone(value) or value
            await _type_text(page, where.first, value, again)
            return {"kind": "digits", "text": value}
        short = cut(value, c.maxlength, c.maxwords)
        if short != value and c.maxlength and c.maxlength < 60:
            raise AdapterError(
                "rejected", f"'{c.label}' takes only {c.maxlength} letters: your answer is longer."
            )
        await _type_text(page, where.first, short, again)
        return {"kind": "text", "text": short}
    if c.ctl == "single":
        if bf.norm(value) in ("yes", "true", "agree", "i agree", "accept", "i accept", "1"):
            await _tick(page, where.first)
            return {"kind": "tick"}
        return {}
    options = c.every or c.options
    dial = values.get("phone", "") if c.dial else ""
    several = [v.strip() for v in value.split(";") if v.strip()] if c.multi else [value]
    if c.pick_max:
        several = several[: c.pick_max]
    if c.ctl == "combo":
        said = [await choose(page, c, v, country, dial) for v in several]
        return {"kind": "choices", "texts": said, "dial": dial_code(dial)}
    picked: list[int] = []
    for v in several:
        i = dial_choice(options, dial, country) if dial else bf.pick(options, v)
        if i is None:
            raise _no_choice(c)
        if i not in picked:
            picked.append(i)
    if c.pick_min and len(picked) < c.pick_min:
        raise AdapterError("rejected", f"'{c.label}' needs {c.pick_min} choices.")
    texts = [options[i] for i in picked]
    if c.ctl == "select":
        if c.multi:
            await where.first.select_option(
                index=await where.first.evaluate(
                    "(el, t) => [...el.options].map((o, i) => t.includes(o.text.replace(/\\s+/g,"
                    " ' ').trim()) ? i : -1).filter(i => i >= 0)",
                    texts,
                ),
                force=c.hidden,
            )
        else:
            await _set_select(page, c.selector, texts[0], c.hidden)
        return {"kind": "choices", "texts": texts}
    if c.ctl == "group":
        for i in picked:
            await _tick(page, where.nth(i))
        if again and c.multi:
            for i in range(len(options)):
                if i not in picked:
                    await _tick(page, where.nth(i), off=True)
    elif c.ctl == "buttons":
        now = (await look(page, [c]))[0].get("chosen") or []
        for i in picked:
            if i not in now:
                await ways.press(where.nth(i))
    return {"kind": "index", "on": sorted(picked), "texts": texts}


# ---------------------------------------------------------------------- documents


def document(c: bf.Control, data: bytes, name: str, cv_text: str) -> tuple[bytes, str, str]:
    """(bytes, name, type) of a document for this box: called what it is, and a PDF made from the
    CV's text when the box does not take the kind of file on hand."""
    kind = (
        "pdf" if data[:5] == b"%PDF-"
        else "docx" if data[:4] == b"PK\x03\x04"
        else "doc" if data[:4] == b"\xd0\xcf\x11\xe0"
        else "rtf" if data[:5] == b"{\\rtf"
        else ""
    )  # fmt: skip
    stem, _, end = name.rpartition(".")
    if not stem:
        stem, end = name, ""
    kind = kind or (end.lower() if end.lower() in MIME else "pdf")
    takes = [t.strip() for t in c.accept.split(",") if t.strip()]
    fine = not takes or f".{kind}" in takes or MIME[kind] in takes or "*/*" in takes
    if not fine and (".pdf" in takes or MIME["pdf"] in takes) and cv_text and c.name == "resume":
        data, kind = cvfile.render_pdf(cv_text), "pdf"
    if end.lower() != kind:
        name = f"{stem if end.lower() in MIME else name}.{kind}"
    return data, name, MIME[kind]


async def _give(page: Any, c: bf.Control, data: bytes, name: str, mime: str) -> None:
    file = {"name": name, "mimeType": mime, "buffer": data}
    where = page.locator(c.selector).first
    if c.itype != "drop":
        await where.set_input_files(file)
        return
    # no file box on the page: its button asks for one, or the file is dropped on it
    try:
        async with page.expect_file_chooser(timeout=800) as asked:
            await where.click(timeout=3000)
        await (await asked.value).set_files(file)
    except Exception:  # noqa: BLE001 - it did not ask: drop it
        held = await page.evaluate_handle(
            "([b, name, type]) => { const d = new DataTransfer(); d.items.add(new File("
            "[Uint8Array.from(atob(b), x => x.charCodeAt(0))], name, { type })); return d; }",
            [base64.b64encode(data).decode(), name, mime],
        )
        for kind in ("dragenter", "dragover", "drop"):
            await where.dispatch_event(kind, {"dataTransfer": held})


async def _awake(page: Any, c: bf.Control) -> None:
    """Some pages draw their file box before it works: a file given too early is lost. Wait until
    the page has what it needs to send one."""
    end = time.monotonic() + AWAKE_S
    while time.monotonic() < end:
        if not (await look(page, [c]))[0].get("asleep"):
            return
        await asyncio.sleep(0.2)


def file_kept(got: dict[str, Any]) -> bool:
    return bool(got.get("files") or got.get("shows") or got.get("kept"))


async def attach(page: Any, c: bf.Control, data: bytes, name: str, mime: str) -> dict[str, Any]:
    """Give the form a document and wait until it has it. A site that refuses it is tried once more;
    then the application stops, because an application without its CV is worth nothing."""
    trouble = ""
    for _ in range(3):
        await _awake(page, c)
        began = time.monotonic()
        await _give(page, c, data, name, mime)
        await quiet(page, 120, 1500)
        got: dict[str, Any] = {}
        while time.monotonic() - began < UPLOAD_S:
            got = (await look(page, [c], [name]))[0]
            # (no longer found: the site has put its own "CV received" in place of the box)
            if not got["busy"] and not _busy(page, "xhr", "fetch", oldest=UPLOAD_S):
                break
            await asyncio.sleep(0.1)
        t = traffic(page)
        lost = any(at >= began for at in (t.refused if t else []))
        if got.get("wrong") or lost:
            trouble = str(got.get("error") or "")[:120]
            continue
        if not got.get("found") or file_kept(got):
            return {"kind": "file", "name": name}
    raise AdapterError(
        "rejected",
        f"The site would not take the file for '{c.label}'" + (f": {trouble}" if trouble else "."),
    )


# ---------------------------------------------------------------------- reading it back


async def look(
    page: Any, controls: list[bf.Control], names: list[str] | None = None
) -> list[dict[str, Any]]:
    """What the page holds for these controls."""
    items = [
        {"selector": c.selector, "ctl": c.ctl, "type": c.itype, "parts": c.parts, "names": names}
        for c in controls
    ]
    return list((await page.evaluate(VERIFY, items))["controls"])


def _plain(text: str) -> str:
    return re.sub(r"\s+", " ", text or "").strip().casefold()


def _same_words(a: str, b: str) -> bool:
    x, y = bf.norm(a) or _plain(a), bf.norm(b) or _plain(b)
    return bool(x and y) and (x == y or f" {x} " in f" {y} " or f" {y} " in f" {x} ")


def only_number(text: str) -> str:
    """The one number in it ("1500 usd monthly"), or "" when there is none or more than one."""
    found = re.findall(r"\d[\d,. ]*", text)
    return found[0].strip(" .,") if len(found) == 1 else ""


def same_number(a: str, b: str) -> bool:
    """The same number written another way: "1500", "1,500", "$1 500.00"."""

    def bare(t: str) -> str:
        t = re.sub(r"^[$€£₦]\s*", "", t.strip())
        if not re.fullmatch(r"\d{1,3}([ ,.]\d{3})+([.,]\d{1,2})?|\d+([.,]\d{1,2})?", t):
            return ""
        m = re.search(r"[.,](\d{1,2})$", t)
        part = m[1] if m else ""
        whole = re.sub(r"\D", "", t[: m.start()] if m else t)
        return whole + (f".{part}" if part.strip("0") else "")

    return bool(bare(a)) and bare(a) == bare(b)


_FILE_WORDS = r"(resume|cv|curriculum|lebenslauf|curriculo|hoja de vida|file|document|attachment)"
_MISSING = (
    r"(required|missing|must|need|upload|attach|provide|obligatoire|requis|erforderlich|pflicht"
    r"|obligatori|requerid|verplicht)"
)
WANTS_FILE = re.compile(
    rf"\b{_FILE_WORDS}\b.{{0,60}}{_MISSING}|{_MISSING}.{{0,60}}\b{_FILE_WORDS}\b", re.I
)


def wants_file(said: str, label: str) -> bool:
    """Does what the form says is wrong mean this document ("Resume/CV is required")?"""
    plain = "".join(
        ch for ch in unicodedata.normalize("NFD", said) if not unicodedata.combining(ch)
    )
    name = re.sub(r"[^a-z ]+", " ", label.lower()).split()
    cover = any(w in ("cover", "letter", "motivation") for w in name)
    if cover != bool(re.search(r"cover|letter|motivation", plain, re.I)):
        return False
    return bool(WANTS_FILE.search(plain))


async def clear(page: Any, c: bf.Control) -> bool:
    """Empty a box that need not be filled. False when it will not go."""
    if c.ctl not in ("text", "select"):
        return False
    try:
        where = page.locator(c.selector).first
        if c.ctl == "select":  # back to its own "please choose"
            await where.select_option(value="", timeout=3000)
        else:
            await where.fill("", timeout=3000)
        await quiet(page, 80, 600)
        return not held(c, (await look(page, [c]))[0])
    except Exception:  # noqa: BLE001 - it stays as it is, and the application stops
        return False


def agrees(c: bf.Control, want: dict[str, Any], got: dict[str, Any]) -> bool | None:
    """Whether the box holds what was meant for it. None: the page does not say."""
    if not got["found"] or not want:
        return None
    kind, value = want["kind"], got.get("value")
    if kind == "file":
        return file_kept(got) and not got["wrong"]
    if kind == "tick":
        return value == "yes"
    if kind == "index":
        return None if got["chosen"] is None else list(got["chosen"]) == want["on"]
    if kind == "choices":
        if got["chosen"] is None:
            return None
        if want.get("dial") and any(re.search(rf"\b{want['dial']}\b", x) for x in got["chosen"]):
            return True
        have = [str(x) for x in got["chosen"]]
        if want.get("dial"):
            return bool(have) or None
        return (
            len(have) == len(want["texts"])
            and all(any(_same_words(w, h) for h in have) for w in want["texts"])
            or (len(want["texts"]) > 1 and all(w in " ".join(have) for w in want["texts"]))
        )
    if value is None:
        return None
    if kind == "date":
        if isinstance(value, list):
            shown = dict(zip([p["part"] for p in c.parts], [str(v) for v in value], strict=True))
            y, m, d = want["iso"].split("-")
            month = month_of(shown.get("m", "")) or int(re.sub(r"\D", "", shown.get("m", "")) or 0)
            day = re.sub(r"\D", "", shown.get("d", ""))
            return (
                month == int(m)
                and shown.get("y") == y
                and ("d" not in shown or int(day or 0) == int(d))
            )
        got_date = read_date(str(value), want["order"])
        return bool(got_date[:7] == want["iso"][:7] if want["monthly"] else got_date == want["iso"])
    text = str(value)
    if kind == "digits":
        a, b = re.sub(r"\D", "", want["text"]).lstrip("0"), re.sub(r"\D", "", text).lstrip("0")
        code = dial_code(want["text"])
        home = a[len(code) :] if code else a
        return bool(b) and (a.endswith(b) and len(b) >= len(home) or b.endswith(home))
    if kind == "number":
        try:
            return float(text) == float(re.sub(r"[^0-9.\-]", "", want["text"]))
        except ValueError:
            return False
    if kind == "place":
        city = bf.norm(want["said"].split(",")[0])
        return bool(city) and city in bf.norm(text) or _plain(text) == _plain(want["text"])
    a, b = _plain(want["text"]), _plain(text)
    if a == b or same_number(a, b):
        return True
    if c.required and same_number(only_number(a), b):
        return True  # a box that keeps numbers only: the number is all it can be told
    bare = [re.sub(r"^https?://(www\.)?|/$", "", x) for x in (a, b)]
    return bare[0] == bare[1]


def held(c: bf.Control, got: dict[str, Any]) -> str:
    """What a box holds, in words, for the record of what was sent."""
    if c.ctl == "file":
        return ", ".join(got.get("files") or [])
    if c.ctl == "single":
        return "Yes" if got["value"] == "yes" else ""
    options = c.every or c.options
    if c.ctl in ("group", "buttons"):
        return "; ".join(options[i] for i in got["chosen"] or [] if i < len(options))
    if c.ctl in ("select", "combo"):
        return "; ".join(str(x) for x in got["chosen"] or [])
    value = got.get("value") or ""
    return " ".join(str(v) for v in value if v) if isinstance(value, list) else str(value)
