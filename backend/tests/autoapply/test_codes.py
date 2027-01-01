"""A code the employer emails while an application is being sent: read from the mailbox when it is
certain, asked of the person when the page wants a person, and never guessed or kept."""

import asyncio
import socket
import threading
import time
import uuid
from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import select

from app.autoapply import codes
from app.autoapply.adapters import AdapterError, InboundMessage
from app.autoapply.codes import Wanted, code_in, find, from_them
from app.models import Application, EmailedCode, JobPosting, SubmissionAttempt
from tests.autoapply.conftest import apps, connect_mailbox, job, start

NOW = datetime(2026, 12, 29, 12, 0, tzinfo=UTC)


def mail(text: str, *, sender="no-reply@us.greenhouse-mail.io", subject="Security code for Acme",
         at: datetime = NOW) -> InboundMessage:  # fmt: skip
    return InboundMessage(uuid.uuid4().hex, None, "m", sender, subject, text, at, None, [])


@pytest.mark.parametrize(
    "text, length, want",
    [
        ("Copy and paste this code into the field: kQ7xZbT2 then submit", 8, {"kQ7xZbT2"}),
        ("Your verification code is 482913. It expires in 10 minutes.", 6, {"482913"}),
        ("482913 is your verification code", 6, {"482913"}),
        ("482913 is your Acme security code. It ends soon.", 6, {"482913"}),
        ("Job 551204 at Acme. Your code: 482913", 6, {"482913"}),
        ("Your code: 482913", None, {"482913"}),
        ("Enter the code: kQxZbTwd", 8, {"kQxZbTwd"}),
        ("Use the code we sent before midnight in 2026", None, set()),
        ("This code is required by LinkedIn members", 8, set()),
        ("The security code is attached", 8, set()),
        ("Your code is 1234", 6, set()),
    ],
)
def test_a_code_is_read_only_where_there_is_one(text, length, want):
    assert code_in("", text, length) == want


def test_only_the_hiring_system_or_the_employer_is_believed():
    assert from_them("Greenhouse <no-reply@us.greenhouse-mail.io>", "x", "Acme", ())
    assert from_them("Acme Careers <jobs@acme.com>", "Your verification code", "Acme Inc", ())
    assert not from_them("My Bank <no-reply@bank.com>", "Your security code", "Acme", ())
    assert not from_them("Acme <jobs@acme.com>", "Thanks for applying", "Acme", ())


def test_the_newest_one_after_the_press_and_never_a_guess():
    want = Wanted(8)
    old, new = mail("code: aaaa1111", at=NOW - timedelta(hours=1)), mail("code: bbbb2222")
    assert find([old], want, "Acme", (), NOW) is None  # from an earlier application
    assert find([old, new], want, "Acme", (), NOW) == "bbbb2222"
    assert find([new], want, "Acme", (), NOW, used=["bbbb2222"]) is None
    two = mail("your code: bbbb2222 or use this code: cccc3333")
    assert find([two], want, "Acme", (), NOW) is None  # it could be either


# ------------------------------------------------------------------------------ in the browser

BOXES = "".join(f'<input id="security-input-{i}" maxlength="1" aria-label="Security code">' for i in range(8))  # fmt: skip
ONE = '<label>Verification code <input id="vc" name="verification_code"></label>'
PAGE = """<html><body><h1>PM</h1><form id="f"><label>Full name <input name="name" required></label>
<label>Email <input name="email" required></label><label>CV <input type="file" name="cv" required></label>
<div id="extra"></div><button type="submit">Submit application</button></form><script>
let asked=false;f.onsubmit=async e=>{e.preventDefault();
 const code=[...document.querySelectorAll('#extra input')].map(x=>x.value).join('');
 const r=await fetch('/send?code='+code,{method:'POST',body:new FormData(f)});
 if(r.ok){document.body.innerHTML='<h2>Thank you for applying!</h2>';return}
 if(!asked){asked=true;extra.innerHTML=`<p>A verification code was sent to ada@example.com. SAY</p>BOX`}
 else{extra.querySelectorAll('.no').forEach(x=>x.remove());const p=document.createElement('p');p.className='no';p.setAttribute('role','alert');p.textContent='Incorrect security code. Try again.';extra.append(p)}};
</script></body></html>"""
HUMAN = "To submit your application, enter the 8-character code to confirm you&#39;re a human."
PLAIN = "Enter the 8-character code to submit your application."


@pytest.fixture(scope="module")
def site():
    pytest.importorskip("playwright")
    import uvicorn
    from starlette.applications import Starlette
    from starlette.responses import HTMLResponse, JSONResponse
    from starlette.routing import Route

    got: list[str] = []

    async def page(request):
        n = request.path_params["n"]
        say, box = (HUMAN if "human" in n else PLAIN), (ONE if "one" in n else BOXES)
        return HTMLResponse(PAGE.replace("SAY", say).replace("BOX", box))

    async def send(request):
        code = request.query_params["code"]
        got.append(code)
        return JSONResponse({}, status_code=200 if code == "kQ7xZbT2" else 428)

    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        port = s.getsockname()[1]
    app = Starlette(routes=[Route("/p/{n}", page), Route("/send", send, methods=["POST"])])
    server = uvicorn.Server(uvicorn.Config(app, host="127.0.0.1", port=port, log_level="error"))
    thread = threading.Thread(target=server.run, daemon=True)
    thread.start()
    while not server.started:
        time.sleep(0.02)
    yield f"http://127.0.0.1:{port}", got
    server.should_exit = True
    thread.join(timeout=5)


async def apply(site, name, answers):
    """Apply on the page; `answers` are what the desk gives, one after another."""
    from playwright.async_api import async_playwright

    from app.autoapply import browserform
    from tests.autoapply.test_forms_benchmark import Shared

    wants: list[Wanted] = []

    async def desk(want, pressed):
        wants.append(want)
        return answers.pop(0) if answers else None

    async def progress(kind, **data):
        return None

    progress.code = desk
    site[1].clear()
    async with async_playwright() as pw:
        try:
            browser = await pw.chromium.launch(args=["--no-sandbox"])
        except Exception:
            pytest.skip("no browser here")
        form = browserform.BrowserForm(hosts=("127.0.0.1",), manager=Shared(browser))
        try:
            return await form.submit(
                f"{site[0]}/p/{name}",
                idempotency_key=uuid.uuid4().hex,
                values={"name": "Ada Okoye", "email": "ada@example.com"},
                cv_text="Ada",
                cv_filename="cv.pdf",
                progress=progress,
            ), wants
        except AdapterError as exc:
            return exc, wants
        finally:
            await browser.close()


@pytest.mark.parametrize("name", ["boxes", "one"])
async def test_the_code_is_typed_in_and_the_application_goes(site, name):
    out, wants = await apply(site, name, ["kQ7xZbT2"])
    assert not isinstance(out, AdapterError), out.message
    assert "Thank you" in out.evidence and site[1] == ["", "kQ7xZbT2"]
    assert wants[0].length == 8 and wants[0].person is False


async def test_a_page_that_wants_a_person_says_so(site):
    out, wants = await apply(site, "human", [])
    assert wants[0].person is True and wants[0].length == 8
    assert out.code == "code_needed" and site[1] == [""]


async def test_a_wrong_code_gets_one_more_try_and_no_third(site):
    out, _ = await apply(site, "boxes", ["wrong123", "kQ7xZbT2"])
    assert not isinstance(out, AdapterError), out.message
    out, wants = await apply(site, "boxes", ["wrong123", "wrong456", "kQ7xZbT2"])
    assert out.code == "code_needed" and len(wants) == 2


# ---------------------------------------------------------------------- the desk and the person


@pytest.fixture
def quick(monkeypatch):
    monkeypatch.setattr(codes, "EVERY_S", 0.02)
    monkeypatch.setattr(codes, "READ_FOR", timedelta(seconds=0.6))
    monkeypatch.setattr(codes, "PERSON_FOR", timedelta(seconds=5))


@pytest.fixture
async def waiting(ada, discovery_source, form, tick, clock, maker, quick):
    """An application that stopped because the employer emailed a code."""
    clock.now = datetime.now(UTC)
    discovery_source.postings = [job(1)]
    await start(ada)
    await connect_mailbox(ada)

    async def needs(*a, **kw):
        raise AdapterError("code_needed", codes.ON_PAGE)

    real, form.submit = form.submit, needs
    await tick()
    form.submit = real
    return (await apps(ada))[0]


def desk_for(maker, settings, mailbox, app, posting):
    async def alive():
        return None

    return codes.Desk(maker, settings, mailbox, app, posting, alive)


async def both(maker):
    async with maker() as db:
        app = (await db.execute(select(Application))).scalar_one()
        return app, await db.get(JobPosting, app.posting_id)


async def test_nothing_was_sent_so_it_costs_nothing_and_the_person_is_told_once(
    waiting, ada, maker, clock
):
    from app.autoapply import waiting as waits

    assert waiting["status"] == "needs_input" and waiting["needs_input"][0]["kind"] == "code"
    async with maker() as db:
        attempt = (await db.execute(select(SubmissionAttempt))).scalar_one()
        assert (attempt.state, attempt.failure_class) == ("cancelled", "code_needed")
        user = attempt.user_id
    told = []

    class Notifier:
        async def code_needed(self, *a):
            told.append(a)
            return True

    for _ in range(2):
        await waits.tell_of_codes(maker, Notifier(), clock.now, user)
    assert [t[1:] for t in told] == [(waiting["id"], "Senior Product Manager", "Acme")]


async def test_a_plain_code_comes_from_the_mailbox_by_itself(waiting, maker, settings, mailbox):
    app, posting = await both(maker)
    mailbox.inbox.append(mail("Your code: kQ7xZbT2", at=datetime.now(UTC)))
    desk = desk_for(maker, settings, mailbox, app, posting)
    assert await desk(Wanted(8), datetime.now(UTC)) == "kQ7xZbT2"
    async with maker() as db:
        row = (await db.execute(select(EmailedCode))).scalar_one()
        assert (row.state, row.code) == ("done", None)  # nothing is kept


async def test_one_for_a_person_is_never_sent_without_them(waiting, maker, settings, mailbox):
    app, posting = await both(maker)
    mailbox.inbox.append(mail("Your code: kQ7xZbT2", at=datetime.now(UTC)))
    desk = desk_for(maker, settings, mailbox, app, posting)
    assert await desk(Wanted(8, person=True), datetime.now(UTC)) is None


async def test_the_person_is_there_and_sends_it_on(waiting, ada, maker, settings, mailbox, clock):
    url = f"/api/autoapply/applications/{waiting['id']}"
    r = await ada.post(f"{url}/send-with-code")
    assert r.status_code == 200 and r.json()["status"] == "queued", r.text
    assert (await ada.get(url)).json()["code"]["state"] == "opening"
    assert (await ada.post(f"{url}/code", json={"code": "kQ7xZbT2"})).status_code == 409  # not yet
    app, posting = await both(maker)
    mailbox.inbox.append(mail("Your code: kQ7xZbT2", at=datetime.now(UTC)))
    desk = desk_for(maker, settings, mailbox, app, posting)
    page = asyncio.create_task(desk(Wanted(8, person=True), datetime.now(UTC)))
    for _ in range(100):
        await asyncio.sleep(0.02)
        clock.now = datetime.now(UTC)
        step = (await ada.get(url)).json()["code"]
        if step and step["state"] == "found":
            break
    assert step["code"] == "kQ7xZbT2" and not page.done()  # it waits for their word
    assert (await ada.post(f"{url}/code", json={"code": "short"})).status_code == 422
    assert (await ada.post(f"{url}/code", json={"code": step["code"]})).status_code == 200
    assert await page == "kQ7xZbT2"


async def test_nobody_elses_application(waiting, new_client, sign_in):
    async with new_client() as c:
        await sign_in(c, "eve@example.com")
        url = f"/api/autoapply/applications/{waiting['id']}"
        assert (await c.post(f"{url}/send-with-code")).status_code == 404
        assert (await c.post(f"{url}/code", json={"code": "123456"})).status_code == 404


async def test_the_one_they_wait_for_goes_first(waiting, ada, discovery_source, form, tick, clock):
    clock.now += timedelta(hours=1)
    assert (
        await ada.post(f"/api/autoapply/applications/{waiting['id']}/send-with-code")
    ).status_code == 200
    await tick()
    assert (await apps(ada))[0]["status"] == "submitted"


def test_a_code_for_another_employer_is_never_taken_for_this_one():
    """Several applications go out at once, all coded by the same hiring system."""
    want = Wanted(8, True)
    other = mail("Your code: aaaa1111", subject="Security code for your application to Motive")
    mine = mail(
        "Your code: bbbb2222",
        subject="Security code for your application to Razorpay",
        at=NOW - timedelta(seconds=5),
    )
    who = "Razorpay Software Private Limited"
    assert find([other, mine], want, who, (), NOW) == "bbbb2222"  # though the other is newer
    assert find([other], want, who, (), NOW, named=True) is None  # not this one: look on
