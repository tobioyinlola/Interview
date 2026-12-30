"""Quick checks: the person passes a check on the employer's page from their own screen. Their taps
are passed on as they are; with nobody there the check is left alone and nothing is sent."""

import asyncio
import socket
import threading
import time
import uuid
from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import select, update

from app.autoapply import codes, live, outbox
from app.autoapply.adapters import AdapterError
from app.autoapply.live import DbWatcher, Tap
from app.models import (
    Application,
    BgTask,
    Campaign,
    LiveView,
    SearchProfile,
    SubmissionAttempt,
    User,
)
from tests.autoapply.conftest import apps, job, start

FORM = """<html><body style="margin:0"><h1>PM</h1><form id="f"><label>Full name <input name="name" required></label>
<label>Email <input name="email" required></label><label>CV <input type="file" name="cv" required></label>
BEFORE<button type="submit">Submit application</button></form><div style="height:900px"></div><script>
const say=()=>document.body.innerHTML='<h2>Thank you for applying!</h2>';
const send=async()=>{const r=await fetch('/send',{method:'POST',body:new FormData(f)});if(r.ok)say()};
let ok=false;
f.onsubmit=e=>{e.preventDefault();if(ok||KIND==='box')return send();
 const d=document.createElement('div');d.id='c';d.style='position:absolute;left:60px;top:200px';
 d.innerHTML='<iframe title="recaptcha challenge" src="/recaptcha/puzzle" width=300 height=300></iframe>';document.body.append(d)};
onmessage=m=>{if(m.data!=='passed')return;ok=true;if(KIND==='box'){tok.value='x'}else{c.remove();if(KIND==='auto')send()}};
</script></body></html>"""
BOX = '<iframe title="recaptcha" src="/recaptcha/puzzle" width=300 height=300></iframe><textarea id="tok" name="g-recaptcha-response" style="display:none"></textarea>'
# only the bottom right part of the picture is right
PUZZLE = """<html><body style="margin:0;height:300px"><script>onclick=e=>{
 if(e.clientX>200&&e.clientY>200)parent.postMessage('passed','*');else document.body.style.background='red'}</script></body></html>"""


@pytest.fixture(scope="module")
def site():
    pytest.importorskip("playwright")
    import uvicorn
    from starlette.applications import Starlette
    from starlette.responses import HTMLResponse, JSONResponse
    from starlette.routing import Route

    got: list[int] = []

    async def page(request):
        k = request.path_params["kind"]
        return HTMLResponse(FORM.replace("KIND", f"'{k}'").replace("BEFORE", BOX * (k == "box")))

    async def puzzle(request):
        return HTMLResponse(PUZZLE)

    async def send(request):
        got.append(1)
        return JSONResponse({})

    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        port = s.getsockname()[1]
    app = Starlette(
        routes=[
            Route("/p/{kind}", page),
            Route("/recaptcha/puzzle", puzzle),
            Route("/send", send, methods=["POST"]),
        ]
    )
    server = uvicorn.Server(uvicorn.Config(app, host="127.0.0.1", port=port, log_level="error"))
    thread = threading.Thread(target=server.run, daemon=True)
    thread.start()
    while not server.started:
        time.sleep(0.02)
    yield f"http://127.0.0.1:{port}", got
    server.should_exit = True
    thread.join(timeout=5)


class Person:
    """Looks at each picture and taps at the next place."""

    alive, checking, wait = None, False, 25.0

    def __init__(self, *places):
        self.places, self.pictures, self.at, self.opened, self.closed = list(places), [], 0, 0, 0

    async def wanted(self):
        return True

    async def moved_on(self):
        return False

    async def open(self):
        self.opened += 1

    async def close(self):
        self.closed += 1

    async def show(self, image):
        self.pictures.append(image)
        self.at += 1
        return self.at

    async def taps(self):
        if not self.pictures or not self.places:
            return []
        x, y, *old = self.places.pop(0)
        return [Tap(x, y, old[0] if old else self.at)]


async def apply(site, kind, person):
    from playwright.async_api import async_playwright

    from app.autoapply import browserform
    from tests.autoapply.test_forms_benchmark import Shared

    async def progress(what, **data):
        return None

    if person:
        progress.hands = person
    site[1].clear()
    async with async_playwright() as pw:
        try:
            browser = await pw.chromium.launch(args=["--no-sandbox"])
        except Exception:
            pytest.skip("no browser here")
        form = browserform.BrowserForm(hosts=("127.0.0.1",), manager=Shared(browser))
        try:
            return await form.submit(
                f"{site[0]}/p/{kind}",
                idempotency_key=uuid.uuid4().hex,
                values={"name": "Ada Okoye", "email": "ada@example.com"},
                cv_text="Ada",
                cv_filename="cv.pdf",
                progress=progress,
            )
        except AdapterError as exc:
            return exc
        finally:
            await browser.close()


@pytest.mark.parametrize("kind", ["auto", "again", "box"])
async def test_the_person_passes_it_and_the_application_goes_once(site, kind):
    # a wrong tap first, and one on a picture that was never shown, which goes nowhere
    who = Person((0.1, 0.1), (0.9, 0.9, 999), (0.9, 0.9))
    out = await apply(site, kind, who)
    assert not isinstance(out, AdapterError), out.message
    assert "Thank you" in out.evidence and site[1] == [1]
    assert who.pictures[0][:2] == b"\xff\xd8" and who.opened == who.closed == 1


@pytest.mark.parametrize("kind", ["auto", "box"])
async def test_without_a_person_it_is_left_alone(site, kind):
    out = await apply(site, kind, None)
    assert (out.code, site[1]) == ("human_check", [])


async def test_a_person_who_does_not_pass_it_sends_nothing(site):
    who = Person((0.1, 0.1))
    who.wait = 3.0
    out = await apply(site, "auto", who)
    assert (out.code, site[1], who.closed) == ("human_check", [], 1)


# ------------------------------------------------------------------------ the taps and the queue


@pytest.fixture
async def stopped(ada, discovery_source, form, tick, clock, maker):
    """An application the server left at a check."""
    clock.now = datetime.now(UTC)
    discovery_source.postings = [job(1)]
    await start(ada)
    await ada.put("/api/autoapply/run/settings", json={"execution_mode": "cloud"})

    async def check(*a, **kw):
        raise AdapterError("human_check", "The form asks for a human check (CAPTCHA).")

    real, form.submit = form.submit, check
    await tick()
    form.submit = real
    async with maker() as db:  # however the person's apps are set, it ends the same way
        await db.execute(
            update(Application).values(
                status="apply_yourself",
                channel="manual",
                match=Application.match.op("||")({"check": True, "needs_desktop": False}),
            )
        )
        await db.commit()
    return (await apps(ada))[0]


async def test_it_is_listed_started_at_once_and_sent(stopped, ada, maker, clock, form, tick):
    q = (await ada.get("/api/autoapply/quick-checks")).json()
    assert [i["id"] for i in q["items"]] == [stopped["id"]] and q["blocked"] is None
    assert q["items"][0]["quick_check"] is True
    url = f"/api/autoapply/applications/{stopped['id']}"
    r = await ada.post(f"{url}/send-with-code")
    assert r.status_code == 200 and r.json()["status"] == "queued", r.text
    async with maker() as db:
        kinds = (await db.execute(select(BgTask.kind))).scalars().all()
    assert kinds.count("autoapply.send") == 1
    assert (await ada.post(f"{url}/send-with-code")).status_code == 409  # once is enough
    seen = {}
    real = form.submit

    async def submit(*a, progress=None, **kw):
        seen["hands"] = getattr(progress, "hands", None)
        return await real(*a, progress=progress, **kw)

    form.submit = submit
    await tick()
    assert seen["hands"] is not None
    got = (await ada.get(url)).json()
    assert got["status"] == "submitted" and got["check_until"] is None, got["status"]
    assert (await ada.get("/api/autoapply/quick-checks")).json()["items"] == []


async def test_not_passed_it_comes_back_and_costs_nothing(stopped, ada, maker, form, tick):
    url = f"/api/autoapply/applications/{stopped['id']}"
    await ada.post(f"{url}/send-with-code")

    async def check(*a, **kw):
        raise AdapterError("human_check", "The form asks for a human check (CAPTCHA).")

    form.submit = check
    await tick()
    got = (await ada.get(url)).json()
    assert got["quick_check"] is True and got["code"] is None
    async with maker() as db:
        states = (await db.execute(select(SubmissionAttempt.state))).scalars().all()
        app = (await db.execute(select(Application))).scalar_one()
    assert set(states) == {"cancelled"} and not codes.person_is_here(app, datetime.now(UTC))


async def _full(maker, days=1, state="confirmed"):
    """The one application a day is used, today (and tomorrow)."""
    today = datetime.now(UTC).date()
    async with maker() as db:
        await db.execute(update(SearchProfile).values(daily_application_cap=1, timezone="UTC"))
        await db.execute(update(Campaign).values(timezone="UTC"))
        first = (await db.execute(select(SubmissionAttempt))).scalars().first()
        for i in range(days):
            db.add(
                SubmissionAttempt(
                    user_id=first.user_id, application_id=first.application_id, channel="form",
                    idempotency_key=f"used-{i}", state=state, local_day=today + timedelta(days=i),
                    claimed_at=datetime.now(UTC) - timedelta(hours=1),
                )
            )  # fmt: skip
        await db.commit()


async def test_when_today_is_full_it_is_one_of_tomorrows(stopped, ada, maker, tick):
    await _full(maker)
    before = (await ada.get("/api/autoapply/run")).json()["counters"]["verified_today"]
    q = (await ada.get("/api/autoapply/quick-checks")).json()
    assert q["blocked"] is None and q["uses_tomorrow"] is True
    url = f"/api/autoapply/applications/{stopped['id']}"
    assert (await ada.post(f"{url}/send-with-code")).status_code == 200
    await tick()
    assert (await ada.get(url)).json()["status"] == "submitted"
    async with maker() as db:
        days = select(SubmissionAttempt.local_day).where(SubmissionAttempt.state == "confirmed")
        got = sorted((await db.execute(days)).scalars())
    today = datetime.now(UTC).date()
    assert got == [today, today + timedelta(days=1)]
    # it is shown on the day it went
    run = (await ada.get("/api/autoapply/run")).json()
    assert run["counters"]["verified_today"] == before + 1 and run["used_today"] == 1
    assert (await ada.get("/api/autoapply/dashboard")).json()["daily"][-1]["sent"] == before + 1


async def test_not_passed_tomorrows_place_is_free_again(stopped, ada, maker, form, tick):
    await _full(maker)

    async def check(*a, **kw):
        raise AdapterError("human_check", "The form asks for a human check (CAPTCHA).")

    form.submit = check
    await ada.post(f"/api/autoapply/applications/{stopped['id']}/send-with-code")
    await tick()
    q = (await ada.get("/api/autoapply/quick-checks")).json()
    assert len(q["items"]) == 1 and q["blocked"] is None and q["uses_tomorrow"] is True


async def test_tomorrow_full_too_waits(stopped, ada, maker):
    await _full(maker, days=2)
    q = (await ada.get("/api/autoapply/quick-checks")).json()
    assert q["blocked"] == "Today's and tomorrow's applications are used."
    r = await ada.post(f"/api/autoapply/applications/{stopped['id']}/send-with-code")
    assert r.status_code == 409


async def test_nobody_at_the_screen_waits_for_tomorrow(stopped, ada, maker, tick):
    await _full(maker)
    async with maker() as db:
        await db.execute(update(Application).values(status="queued", channel="form"))
        await db.commit()
    await tick()
    async with maker() as db:
        assert (await db.execute(select(Application.status))).scalar_one() == "queued"


async def test_only_its_owner_taps_and_only_while_it_is_open(stopped, ada, maker):
    app_id = uuid.UUID(stopped["id"])
    url = f"/api/autoapply/applications/{app_id}/tap"
    body = {"x": 0.25, "y": 0.75, "at": 1798605000123}
    assert (await ada.post(url, json=body)).status_code == 409  # nothing is open
    async with maker() as db:
        uid = (await db.execute(select(Application.user_id))).scalar_one()
        other = User(email="other@example.com")
        db.add(other)
        await db.commit()
    w = DbWatcher(maker, uid, app_id)
    await w.open()
    async with maker() as db:
        assert not await live.tap(db, other.id, app_id, Tap(0.1, 0.1, 1))
        assert not await live.tap(db, uid, uuid.uuid4(), Tap(0.1, 0.1, 1))
    assert (await ada.post(url, json=body)).status_code == 200
    assert (await ada.post(url, json={**body, "x": 0.5})).status_code == 200
    assert (await ada.post(url, json={**body, "x": 1.5})).status_code == 422
    assert await w.taps() == [Tap(0.25, 0.75, body["at"]), Tap(0.5, 0.75, body["at"])]
    assert await w.taps() == []
    at = await w.show(b"\xff\xd8x")
    r = await ada.get("/api/autoapply/run/live.jpg")
    assert int(r.headers["x-taken-at"]) == at  # a tap names the picture it was made on
    await w.close()
    assert (await ada.post(url, json=body)).status_code == 409
    async with maker() as db:
        v = (await db.execute(select(LiveView))).scalar_one()
    assert not v.image and not v.taps and v.check_until is None


async def test_the_next_one_starts_as_soon_as_the_last_ends(
    ada, discovery_source, maker, form, tick
):
    """Start pressed while another is still being finished: no wait for the next round."""
    discovery_source.postings = [job(1), job(2), job(3)]
    await start(ada)
    await ada.put("/api/autoapply/run/settings", json={"execution_mode": "cloud"})

    async def check(*a, **kw):
        raise AdapterError("human_check", "The form asks for a human check (CAPTCHA).")

    real, form.submit = form.submit, check
    for _ in range(3):
        await tick()
    ids = [i["id"] for i in (await ada.get("/api/autoapply/quick-checks")).json()["items"]]
    assert len(ids) == 3
    tried = []

    async def submit(*a, progress=None, **kw):
        hands = progress.hands
        tried.append(str(hands.application_id))
        if len(tried) == 1:
            assert not await hands.moved_on()
            r = await ada.post(f"/api/autoapply/applications/{ids[1]}/send-with-code")
            assert r.status_code == 200
            assert await hands.moved_on()
            raise AdapterError("human_check", "The form asks for a human check (CAPTCHA).")
        assert not await hands.moved_on()
        return await real(*a, progress=progress, **kw)

    form.submit = submit
    await ada.post(f"/api/autoapply/applications/{ids[0]}/send-with-code")
    await tick()
    assert tried == ids[:2]
    assert (await ada.get(f"/api/autoapply/applications/{ids[1]}")).json()["status"] == "submitted"


async def test_a_site_that_turns_us_away_is_left_to_their_own_browser(
    ada, discovery_source, maker, form, tick
):
    from app.autoapply.browserform import PagePicture

    discovery_source.postings = [job(1), job(2), job(3)]
    await start(ada)
    await ada.put("/api/autoapply/run/settings", json={"execution_mode": "cloud"})

    async def check(*a, **kw):
        raise AdapterError("human_check", "The form asks for a human check (CAPTCHA).")

    form.submit = check
    for _ in range(3):
        await tick()
    url = "/api/autoapply/quick-checks"
    ids = [i["id"] for i in (await ada.get(url)).json()["items"]]
    assert len(ids) == 3
    said = "We couldn't submit your application\nIt was flagged as possible spam."

    async def flagged(*a, **kw):  # read as unclear, as it once was
        exc = AdapterError("ambiguous", outbox.FLAGGED)
        exc.page = PagePicture("https://x.example/a", said, b"")
        raise exc

    form.submit = flagged
    for i in ids[:2]:
        r = await ada.post(f"/api/autoapply/applications/{i}/send-with-code")
        assert r.status_code == 200, r.text
        await tick()
    await tick()  # what the page said is read again: not sent
    q = (await ada.get(url)).json()
    assert q["items"] == [] and {i["id"] for i in q["by_hand"]} == set(ids)
    async with maker() as db:
        states = (await db.execute(select(SubmissionAttempt.state))).scalars().all()
    assert set(states) == {"cancelled"}  # it cost nothing
    await _full(maker)  # and nothing is kept from them, today's all used or not
    for i in ids:
        got = (await ada.get(f"/api/autoapply/applications/{i}")).json()
        assert got["status"] == "apply_yourself" and got["by_hand"] and not got["quick_check"]
        assert got["locked"] is None and got["posting"]["application_url"]
        r = await ada.post(f"/api/autoapply/applications/{i}/send-with-code")
        assert r.status_code == 409


async def test_a_closed_job_is_not_listed(stopped, ada, maker):
    from app.models import JobPosting

    async with maker() as db:
        await db.execute(
            update(JobPosting).values(expires_at=datetime.now(UTC) - timedelta(days=1))
        )
        await db.commit()
    assert (await ada.get("/api/autoapply/quick-checks")).json()["items"] == []


async def test_many_taps_at_once_are_all_kept_up_to_a_limit(stopped, maker):
    app_id = uuid.UUID(stopped["id"])
    async with maker() as db:
        uid = (await db.execute(select(Application.user_id))).scalar_one()
    w = DbWatcher(maker, uid, app_id)
    await w.open()

    async def one(i):
        async with maker() as db:
            return await live.tap(db, uid, app_id, Tap(0.5, 0.5, i))

    got = await asyncio.gather(*(one(i) for i in range(25)))
    assert sum(got) == live.MOST_TAPS == len(await w.taps())
