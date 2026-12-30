"""Forms copied from the markup of real Ashby and Workable pages (read, never submitted, in December
2026), each with the thing that used to stop an application: a required mark drawn only by styling,
Yes and No as buttons with a hidden tick box behind, a list with no name, "tick all that apply" with
a name per box, a calendar behind a text box, cookie buttons of type submit after the real one, and a
job alert elsewhere on the page."""

import asyncio
import socket
import threading
import time
from datetime import date

import pytest

pytest.importorskip("playwright")

import uvicorn  # noqa: E402
from starlette.applications import Starlette  # noqa: E402
from starlette.requests import Request  # noqa: E402
from starlette.responses import HTMLResponse  # noqa: E402
from starlette.routing import Route  # noqa: E402

from app.autoapply import ats, browserform  # noqa: E402
from app.autoapply.adapters import AdapterError  # noqa: E402
from app.autoapply.browserform import BrowserForm  # noqa: E402

GOT: list[dict] = []

ASHBY = """<!doctype html><html><head><title>Apply</title><style>
._required_f7cvd_91::after{content:"*"} ._input_1svni_78{position:absolute;opacity:0;width:1px}
</style></head><body><div>
<div class="_fieldEntry_1jxsh_28"><label class="_heading _required_f7cvd_91" for="_systemfield_name">Name</label>
 <input id="_systemfield_name" name="_systemfield_name" required></div>
<div class="_fieldEntry_1jxsh_28"><label class="_heading _required_f7cvd_91" for="_systemfield_email">Email</label>
 <input id="_systemfield_email" type="email" required></div>
<fieldset class="_fieldEntry_1jxsh_28"><label class="_heading _required_f7cvd_91" for="aaaa">Location</label>
 <div><input placeholder="Start typing..." aria-autocomplete="list" aria-haspopup="listbox" role="combobox" id_="place"><button type="button"></button></div>
 <ul id="opts"></ul></fieldset>
<div class="_fieldEntry_1jxsh_28"><label class="_heading _required_f7cvd_91" for="cv">Resume</label>
 <button type="submit" onclick="event.preventDefault()">Upload File</button><input id="cv" type="file" style="display:none"></div>
<div class="_fieldEntry_1jxsh_28" id="spon"><label class="_heading _required_f7cvd_91" for="0d00">Do you require sponsorship to work in the UK now or in the future?</label>
 <div role="group" class="_yesno_1jxsh_149"><button type="button" data-option="yes">Yes</button><button type="button" data-option="no">No</button><input type="checkbox" class="_input_1svni_78" tabindex="-1" name="0d00"></div></div>
<div class="_fieldEntry_1jxsh_28"><label class="_heading _required_f7cvd_91" for="dddd">When could you start?</label>
 <div class="react-datepicker-wrapper"><input type="text" id="when" placeholder="Pick date..." required></div></div>
<fieldset class="_fieldEntry_1jxsh_28" id="orient"><label class="_heading _label" for="a63b">How do you identify your sexual orientation? Please select all that apply.</label>
 <div><span><input type="checkbox" id="x-0" name="Bisexual"></span><label for="x-0">Bisexual</label></div>
 <div><span><input type="checkbox" id="x-1" name="Other"></span><label for="x-1">Other</label></div>
 <div><span><input type="checkbox" id="x-2" name="I prefer not to answer"></span><label for="x-2">I prefer not to answer</label></div></fieldset>
<fieldset class="_fieldEntry_1jxsh_28" id="eth"><label class="_heading _label" for="b63b">Which ethnicity(ies) do you identify with?</label>
 <div><span><input type="checkbox" id="y-0" name="White"></span><label for="y-0">White</label></div>
 <div><span><input type="checkbox" id="y-1" name="Other"></span><label for="y-1">Other</label></div>
 <div><span><input type="checkbox" id="y-2" name="I prefer not to answer"></span><label for="y-2">I prefer not to answer</label></div></fieldset>
<button type="submit" class="ashby-application-form-submit-button">Submit Application</button></div>
<form><p>Job alerts: get new jobs by email</p><input type="email" required placeholder="Enter your email"><button type="submit">Subscribe</button></form>
<script>
const PLACES=["Lagos, Lagos, Nigeria","Lagos, Algarve, Portugal","London, England, United Kingdom"];
const box=document.querySelector("[role=combobox]"),ul=document.getElementById("opts");let place="",spon="";
box.addEventListener("input",()=>{ul.innerHTML="";setTimeout(()=>{ul.innerHTML="";PLACES.filter(p=>box.value&&p.toLowerCase().startsWith(box.value.toLowerCase())).forEach(p=>{const li=document.createElement("li");li.setAttribute("role","option");li.textContent=p;li.onclick=()=>{place=p;box.value=p;ul.innerHTML=""};ul.appendChild(li)})},400)});
document.querySelectorAll("#spon button").forEach(b=>b.onclick=()=>{spon=b.dataset.option});
const w=document.getElementById("when");w.addEventListener("blur",()=>{if(!/^\\d\\d\\/\\d\\d\\/\\d{4}$/.test(w.value))w.value=""});
document.querySelector(".ashby-application-form-submit-button").onclick=async()=>{
 const miss=!place?"Location":!spon?"Do you require sponsorship":"";
 if(miss||location.search.includes("refuse")){const p=document.createElement("p");p.textContent="Your form needs corrections: Missing entry for required field: "+(miss||"Name");document.body.prepend(p);return}
 const names=[...document.querySelectorAll("fieldset input:checked")].map(x=>x.closest("fieldset").id+":"+x.name);
 await fetch("/got",{method:"POST",body:JSON.stringify({place,spon,when:w.value,names,cv:document.getElementById("cv").files.length})});
 if(location.search.includes("quiet"))return;
 document.body.innerHTML="<h1>Success</h1><p>Your application was successfully submitted.</p>"};
</script></body></html>"""

WORKABLE = """<!doctype html><html><head><title>Apply</title></head><body><form id="f" data-ui="application-form">
<label for="firstname">First name *</label><input id="firstname" name="firstname" required>
<label for="email">Email *</label><input id="email" name="email" type="email" required>
<label for="cv">Resume</label><input id="cv" type="file" name="resume" required>
<div><span><span>*</span><span id="q_label"><strong>Have you previously worked for us?</strong></span></span>
<fieldset role="radiogroup" data-ui="CA_24057" aria-labelledby="q_label">
<label><div role="radio" aria-required="true"><input type="radio" name="CA_24057" value="1" required></div><span>Yes</span></label>
<label><div role="radio" aria-required="true"><input type="radio" name="CA_24057" value="2" required></div><span>No</span></label></fieldset></div>
<button type="submit" data-ui="apply-button">Submit application</button></form>
<button type="submit" data-ui="cookie-consent-settings" onclick="document.title='wrong'">Cookies settings</button>
<div style="display:none"><button type="submit" data-ui="update-cookie-preferences">Cookie settings</button></div>
<script>document.getElementById("f").onsubmit=async e=>{e.preventDefault();
 await fetch("/got",{method:"POST",body:JSON.stringify({worked:new FormData(e.target).get("CA_24057")})});
 document.body.innerHTML="<p>Thank you for applying</p>"}</script></body></html>"""

ALERT = """<!doctype html><html><head><title>Product Manager</title></head><body><h1>Product Manager</h1>
<p>Great job.</p><form><input type="email" required placeholder="Enter your email"><button type="submit">Apply</button>
</form></body></html>"""


async def got(request: Request):
    GOT.append(await request.json())
    return HTMLResponse("ok")


PAGES = {"/ashby": ASHBY, "/workable": WORKABLE, "/alert": ALERT}


async def page(request: Request):
    return HTMLResponse(PAGES[request.url.path])


@pytest.fixture(scope="module")
def site():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        port = s.getsockname()[1]
    app = Starlette(routes=[*(Route(p, page) for p in PAGES), Route("/got", got, methods=["POST"])])
    server = uvicorn.Server(uvicorn.Config(app, host="127.0.0.1", port=port, log_level="error"))
    thread = threading.Thread(target=server.run, daemon=True)
    thread.start()
    while not server.started:
        time.sleep(0.05)
    yield f"http://127.0.0.1:{port}"
    server.should_exit = True
    thread.join(timeout=5)


@pytest.fixture
def form(monkeypatch):
    GOT.clear()
    monkeypatch.setattr(browserform, "SUBMIT_MS", 3000)
    return BrowserForm(hosts=("127.0.0.1",))


VALUES = {
    "name": "Ada Okoye",
    "first_name": "Ada",
    "email": "ada@example.com",
    "location": "Lagos, Nigeria",
    "requires_sponsorship": "No",
    "notice_period": "Two weeks",
}


def send(form, url, **more):
    return asyncio.run(
        form.submit(
            url, idempotency_key=url, values={**VALUES, **more}, cv_text="CV", cv_filename="cv.pdf"
        )
    )


def test_every_question_on_a_real_ashby_page_is_seen_and_known_to_be_required(form, site):
    fields = {f.name: f for f in asyncio.run(form.read_form(f"{site}/ashby")).fields}
    assert set(fields) == {
        "name", "email", "location", "resume", "requires_sponsorship", "notice_period",
        "eeo_orientation", "eeo_race",
    }  # fmt: skip
    assert fields["location"].required and fields["requires_sponsorship"].required
    assert fields["requires_sponsorship"].options == ["Yes", "No"]
    assert fields["eeo_orientation"].options == ["Bisexual", "Other", "I prefer not to answer"]
    assert not fields["eeo_orientation"].required


def test_a_real_ashby_page_is_filled_in_and_its_thank_you_is_kept_as_proof(form, site):
    receipt = send(form, f"{site}/ashby")
    (sent,) = GOT
    assert sent["place"] == "Lagos, Lagos, Nigeria" and sent["spon"] == "no" and sent["cv"] == 1
    m, d, y = map(int, sent["when"].split("/"))
    assert 13 <= (date(y, m, d) - date.today()).days <= 14
    assert sent["names"] == ["orient:I prefer not to answer", "eth:I prefer not to answer"]
    assert "successfully submitted" in receipt.evidence.lower()
    assert receipt.page.image[:2] == b"\xff\xd8" and "successfully submitted" in receipt.page.text


def test_words_saying_it_was_not_sent_are_a_refusal_not_a_mystery(form, site):
    with pytest.raises(AdapterError) as e:
        send(form, f"{site}/ashby?refuse")
    assert e.value.code == "rejected" and "Missing entry" in e.value.message
    assert not GOT


def test_when_the_page_says_nothing_a_picture_of_it_is_kept(form, site):
    with pytest.raises(AdapterError) as e:
        send(form, f"{site}/ashby?quiet")
    assert e.value.code == "ambiguous" and e.value.page.image


def test_the_application_is_sent_not_the_cookie_settings_opened(form, site):
    fields = {f.label: f for f in asyncio.run(form.read_form(f"{site}/workable")).fields}
    q = fields["Have you previously worked for us?"]  # not "Yes", its first choice
    receipt = send(form, f"{site}/workable", **{q.name: "No"})
    assert GOT == [{"worked": "2"}] and "thank you" in receipt.evidence.lower()


def test_a_job_alert_is_not_an_application_form(form, site):
    with pytest.raises(AdapterError, match="No application form"):
        asyncio.run(form.read_form(f"{site}/alert"))


def test_job_boards_are_never_filled_in():
    f = BrowserForm(hosts=("*",))
    for u in (
        "https://www.arbeitnow.co.uk/jobs/x", "https://jobicy.com/jobs/1-pm",
        "https://himalayas.app/companies/a/jobs/b", "https://weworkremotely.com/remote-jobs/a",
        "https://remoteok.com/remote-jobs/1", "https://www.linkedin.com/jobs/view/1",
    ):  # fmt: skip
        assert ats.is_board(u) and not f.supports(u), u
    for u in (
        "https://jobs.ashbyhq.com/a/b",
        "https://careers.acme.com/1",
        "https://notjobicy.com/1",
    ):
        assert not ats.is_board(u) and f.supports(u), u


@pytest.mark.parametrize(
    ("said", "days"),
    [("Two weeks", 14), ("1 month", 30), ("Immediately", 0), ("30 days", 30), ("a week", 7)],
)
def test_a_notice_period_becomes_a_date(said, days):
    today = date(2026, 12, 28)
    assert (date.fromisoformat(browserform.a_date(said, today)) - today).days == days
    assert browserform.a_date("It depends", today) == ""
    assert browserform.a_date("5 March 2027", today) == "2027-03-05"


def test_the_same_city_in_another_country_is_never_chosen():
    options = ["Paris, Texas, United States", "Paris, Île-de-France, France"]
    assert browserform.pick_place(options, "Paris, France") == 1
    assert browserform.pick_place(options[:1], "Paris, France") is None
    # a country may be written by its code
    assert browserform.pick_place(["Lagos, Faro, PRT", "Lagos, NGA"], "Lagos, Nigeria") == 1
    assert browserform.pick_place(["Lagos, Faro, PRT"], "Lagos, Nigeria") is None
