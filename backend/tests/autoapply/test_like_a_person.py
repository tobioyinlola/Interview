"""Filling in a form the way a person does: finding it when another site shows it in a frame,
answering what only appears along the way, choosing the list's own words, and correcting what the
form refuses. And being watched while doing it."""

import asyncio
import json

import pytest

pytest.importorskip("playwright")

from app.autoapply import browserform
from app.autoapply.adapters import AdapterError
from app.autoapply.browserform import BrowserForm, other_phone
from tests.autoapply import test_live_shapes as shapes
from tests.autoapply.test_live_shapes import GOT, VALUES

END = 'document.body.innerHTML="<p>Thank you for applying</p>"'
POST = 'await fetch("/got",{method:"POST",body:JSON.stringify(Object.fromEntries([...new FormData(f)].filter(([k])=>k!="cv")))});'
HEAD = """<!doctype html><html><head><title>Apply</title></head><body><h1>Designer</h1><form id="f">
<label for="name">Full name *</label><input id="name" name="name" required>
<label for="email">Email *</label><input id="email" name="email" type="email" required>
<label for="cv">Resume *</label><input id="cv" name="cv" type="file">"""

REVEAL = f"""{HEAD}
<label for="mgr">Have you managed people? *</label><select id="mgr" name="mgr" required>
<option value="">Select</option><option>Yes, I have</option><option>No, I have not</option></select>
<div id="more"></div><button type="submit">Submit application</button></form><script>
const f=document.getElementById("f");
mgr.onchange=()=>{{more.innerHTML=mgr.value.startsWith("Yes")?
 '<label for="many">How many people did you manage? *</label><input id="many" name="many" required>':""}};
f.onsubmit=async e=>{{e.preventDefault();{POST}{END}}}</script></body></html>"""

REFUSES = f"""{HEAD}
<div><label for="phone">Phone *</label><input id="phone" name="phone" required><span class="error" id="pe"></span></div>
<div><label for="yrs">Years in design *</label><input id="yrs" name="yrs" required><span class="error" id="ye"></span></div>
<button type="submit">Submit application</button></form><script>
const f=document.getElementById("f");f.noValidate=true;let n=0;
f.onsubmit=async e=>{{e.preventDefault();n++;pe.textContent=ye.textContent="";
 if(!/^0\\d{{10}}$/.test(phone.value))pe.textContent="Please enter a valid local phone number";
 if(!/^\\d+$/.test(yrs.value))ye.textContent="Please enter a whole number";
 if(pe.textContent||ye.textContent)return;
 {POST}await fetch("/got",{{method:"POST",body:JSON.stringify({{presses:n}})}});{END}}}</script></body></html>"""

CAREERS = """<!doctype html><html><head><title>Careers</title></head><body><h1>Designer at Acme</h1>
<form><input name="q" placeholder="Search jobs"></form><p>Join us.</p>
<iframe src="/reveal" width="800" height="900"></iframe></body></html>"""

shapes.PAGES |= {"/reveal": REVEAL, "/refuses": REFUSES, "/careers": CAREERS}
site = shapes.site


@pytest.fixture
def form(monkeypatch):
    GOT.clear()
    monkeypatch.setattr(browserform, "SUBMIT_MS", 6000)
    monkeypatch.setattr(browserform, "WATCH_EVERY", 0.1)
    return BrowserForm(hosts=("127.0.0.1",))


class Helper:
    """Stands in for the answers on file and the model."""

    def __init__(self, **known):
        self.known, self.asked = known, []

    async def __call__(self, questions):
        self.asked += questions
        return {q["field"]: self.known[q["field"]] for q in questions if q["field"] in self.known}


def send(form, url, ask=None, watcher=None, **more):
    return asyncio.run(
        form.submit(
            url,
            idempotency_key=url,
            values={**VALUES, **more},
            cv_text="CV",
            cv_filename="cv.pdf",
            ask=ask,
            watcher=watcher,
        )
    )


def test_a_question_that_only_appears_after_an_answer_is_answered(site, form):
    ask = Helper(many="4")
    r = send(form, f"{site}/reveal", ask, mgr="Yes, I have")
    assert "thank you" in r.evidence.lower()
    assert GOT[-1]["many"] == "4" and GOT[-1]["mgr"] == "Yes, I have"
    assert [q["field"] for q in ask.asked] == ["many"]


def test_nobody_can_answer_it_so_nothing_is_sent(site, form):
    with pytest.raises(AdapterError) as e:
        send(form, f"{site}/reveal", Helper(), mgr="Yes, I have")
    assert e.value.code == "needs_input" and e.value.need[0]["field"] == "many"
    assert GOT == []


def test_the_lists_own_words_are_chosen_when_the_answer_is_worded_differently(site, form):
    ask = Helper(mgr="No, I have not")
    send(form, f"{site}/reveal", ask, mgr="It depends")
    assert GOT[-1]["mgr"] == "No, I have not"
    assert ask.asked[0]["options"] == ["Yes, I have", "No, I have not"]
    assert "It depends" in ask.asked[0]["reason"]  # "Never" is now understood as the "No"


def test_what_the_form_refuses_is_corrected_and_sent_once(site, form):
    ask = Helper(yrs="6")
    send(form, f"{site}/refuses", ask, phone="+2348012345678", yrs="about six")
    assert GOT[0]["phone"] == "08012345678" and GOT[0]["yrs"] == "6"
    assert GOT[1] == {"presses": 2} and len(GOT) == 2
    assert "whole number" in ask.asked[0]["reason"]


def test_a_form_that_keeps_refusing_is_given_up_with_its_own_words(site, form):
    with pytest.raises(AdapterError) as e:
        send(form, f"{site}/refuses", Helper(), phone="+2348012345678", yrs="about six")
    assert e.value.code == "rejected" and "whole number" in e.value.message
    assert GOT == []


def test_the_form_is_found_inside_another_page(site, form):
    schema = asyncio.run(form.read_form(f"{site}/careers"))
    assert {"name", "email", "resume", "mgr"} <= {f.name for f in schema.fields}
    send(form, f"{site}/careers", mgr="No, I have not")
    assert GOT[-1]["email"] == VALUES["email"]


def test_pictures_are_taken_only_while_someone_watches(site, form):
    class Watcher:
        def __init__(self, looking):
            self.looking, self.shown = looking, []

        async def wanted(self):
            return self.looking

        async def show(self, image):
            self.shown.append(image)

    yes, no = Watcher(True), Watcher(False)
    send(form, f"{site}/reveal", watcher=yes, mgr="No, I have not")
    assert yes.shown and all(i.startswith(b"\xff\xd8") for i in yes.shown)
    form.receipts.clear()
    send(form, f"{site}/reveal", watcher=no, mgr="No, I have not")
    assert no.shown == []


def test_a_number_written_the_way_it_is_at_home():
    assert other_phone("+234 801 234 5678") == "08012345678"
    assert other_phone("+1 (415) 555-0100") == "4155550100"
    assert other_phone("08012345678") == ""
    assert json.dumps(other_phone("+999123")) == '""'
