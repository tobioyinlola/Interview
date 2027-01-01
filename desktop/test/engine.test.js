"use strict";
// The form engine against employer pages served from this machine, driven through the browser's own
// protocol (the same driver the workspace uses). No real application is ever submitted.
const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const { chromium } = require("playwright-core");
const { makeDriver } = require("../src/auto/driver");
const { runJob } = require("../src/auto/engine");
const site = require("./site");

const PDF = Buffer.from("%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n");
const doc = (name) => ({ name, b64: PDF.toString("base64"), sha256: crypto.createHash("sha256").update(PDF).digest("hex") });
const VALUES = {
  first_name: "Ada", last_name: "Obi", email: "ada@example.com", phone: "+234 801", linkedin: "https://linkedin.com/in/ada",
  country: "Nigeria", question_1: "I love the product.", veteran: "I am not a veteran", consent: "yes",
};

const fs = require("node:fs");
const CHROME = process.env.CHROME || "/opt/pw-browsers/chromium";
const SKIP = !fs.existsSync(CHROME) && "no test browser here (set CHROME); the workspace smoke test covers the real app";
if (SKIP) { test("engine tests need a browser", { skip: SKIP }, () => {}); process.exitCode = process.exitCode || 0; }

let browser, server;
test.before(async () => {
  if (SKIP) return;
  server = await site.start();
  browser = await chromium.launch({ executablePath: CHROME, args: ["--no-sandbox"] });
});
test.after(async () => { if (SKIP) return; await browser.close(); await server.close(); });

// What the server says to a form's questions (backend/app/autoapply/planner.py): agreement given by
// turning Auto-Apply on, a voluntary question declined, how the job was found. What is only the
// person's to say comes from `own`, by the words asked, or not at all.
const theServer = (own = [], asked = []) => async (qs) => {
  const out = {};
  for (const q of qs) {
    asked.push(q);
    const said = own.find(([re]) => re.test(q.question));
    const decline = q.options.find((o) => /decline|prefer not|do ?n[o']t wish|do not want/i.test(o));
    if (said) out[q.field] = said[1];
    else if (q.kind === "declaration" && /privacy|terms/i.test(q.question)) out[q.field] = "Yes";
    else if (/gender|race|veteran|disab/i.test(q.question) && decline) out[q.field] = decline;
    else if (/hear about/i.test(q.question)) out[q.field] = "Other";
  }
  return out;
};
const VISA = [/sponsor/i, "No"];
const WORK = [/legally authorized to work in the US/i, "Yes"];

async function open(path, over = {}) {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.goto(server.origin + path);
  const cdp = await ctx.newCDPSession(page);
  let heard = [];
  for (const m of ["Network.requestWillBeSent", "Network.responseReceived", "Network.loadingFailed"]) cdp.on(m, (params) => heard.push({ method: m, params }));
  const events = over.unwatched ? undefined : () => { const got = heard; heard = []; return got; };
  const driver = makeDriver((m, p) => cdp.send(m, p), { pace: 20, events });
  return { page, driver, close: () => ctx.close() };
}
function run(driver, path, over = {}) {
  const events = [];
  const job = { url: server.origin + path, ats: "greenhouse", values: VALUES, documents: { resume: doc("CV.pdf") }, ...over.job };
  job.values = { ...job.values }; // the engine adds what it is told to them
  const ctl = { command: null, authorized: 0, asked: [] };
  const done = runJob({
    page: driver, job,
    say: async (kind, data) => { events.push({ kind, ...data }); if (over.onSay) over.onSay(kind, data, ctl); return ctl.command; },
    authorize: async () => { ctl.authorized += 1; return over.deny ? { ok: false, reason: over.deny } : { ok: true }; },
    intervene: async (r) => { ctl.asked.push(r); return over.answer || "skip"; },
    draft: over.draft || theServer(over.own || [WORK]),
    limits: { submitMs: 3000, stateMs: 1000 },
  });
  return { done, events, ctl };
}

test("fills a Greenhouse-style form, uploads the exact CV and ends on the employer's confirmation", { skip: SKIP }, async () => {
  server.received.length = 0;
  const { driver, close, page } = await open("/jobs/1");
  const r = run(driver, "/jobs/1");
  const out = await r.done;
  assert.equal(out.status, "confirmed", out.message);
  assert.match(out.evidence, /Thank you for applying/);
  assert.equal(r.ctl.authorized, 1);
  const got = server.received.at(-1);
  assert.equal(got.first_name, "Ada");
  assert.equal(got.country, "Nigeria");
  assert.equal(got.consent, "on");
  assert.equal(got.resume.filename, "CV.pdf");
  assert.equal(out.documents[0].sha256, doc("x").sha256);
  assert.equal(got.trap, "", "the hidden honeypot is never filled");
  assert.ok(r.events.some((e) => e.kind === "form_discovered"));
  assert.ok(r.events.some((e) => e.kind === "document_uploaded"));
  assert.ok(r.events.some((e) => e.kind === "application_validated"));
  await close(); void page;
});

test("an Ashby-style form drawn by script: button choices, hidden file input", { skip: SKIP }, async () => {
  server.received.length = 0;
  const { driver, close } = await open("/ashby/jobs/1");
  const r = run(driver, "/ashby/jobs/1", { own: [[/years/i, "Yes"]], job: { ats: "ashby", values: { name: "Ada Obi", email: "ada@example.com", phone: "+234 801", linkedin: "https://x", long1: "A hard problem." } } });
  const out = await r.done;
  assert.equal(out.status, "confirmed", out.message);
  const got = server.received.at(-1);
  assert.equal(got.yesno, "Yes");
  assert.equal(got.long1, "A hard problem.");
  assert.equal(got.resume.filename, "CV.pdf");
  await close();
});

test("a required question with no answer is handed back before anything is typed", { skip: SKIP }, async () => {
  const { driver, close, page } = await open("/jobs/1");
  const values = { ...VALUES }; delete values.question_1;
  const r = run(driver, "/jobs/1", { job: { values } });
  const out = await r.done;
  assert.equal(out.status, "needs_input");
  assert.equal(out.need[0].field, "question_1");
  assert.equal(r.ctl.authorized, 0);
  assert.equal(await page.inputValue("#first_name"), "", "nothing was typed");
  await close();
});

test("a sensitive declaration with no stored answer is never guessed", { skip: SKIP }, async () => {
  const { driver, close } = await open("/jobs/clearance");
  const r = run(driver, "/jobs/clearance", { job: { values: { first_name: "Ada", email: "ada@example.com" } } });
  const out = await r.done;
  assert.equal(out.status, "needs_input");
  assert.match(out.need[0].question, /security clearance/i);
  await close();
});

test("a CAPTCHA asks the person; skipping hands it back and nothing is submitted", { skip: SKIP }, async () => {
  server.received.length = 0;
  const { driver, close } = await open("/jobs/captcha");
  const r = run(driver, "/jobs/captcha", { answer: "skip" });
  const out = await r.done;
  assert.equal(out.status, "handed_over");
  assert.equal(r.ctl.asked.length, 1);
  assert.equal(server.received.length, 0);
  await close();
});

test("a multi-step form is completed screen by screen", { skip: SKIP }, async () => {
  server.received.length = 0;
  const { driver, close } = await open("/jobs/steps");
  const r = run(driver, "/jobs/steps");
  const out = await r.done;
  assert.equal(out.status, "confirmed", out.message);
  assert.equal(out.steps, 2);
  assert.ok(r.events.some((e) => e.kind === "step_completed"));
  assert.equal(server.received.at(-1).question_1, "I love the product.");
  await close();
});

test("skip pressed mid-form ends it before the submit button", { skip: SKIP }, async () => {
  server.received.length = 0;
  const { driver, close } = await open("/jobs/1");
  const r = run(driver, "/jobs/1", { onSay: (kind, d, ctl) => { if (kind === "field_completed" && d.field === "email") ctl.command = "skip"; } });
  const out = await r.done;
  assert.equal(out.status, "interrupted");
  assert.equal(out.command, "skip");
  assert.equal(r.ctl.authorized, 0);
  assert.equal(server.received.length, 0);
  await close();
});

test("the server's last check can refuse: the submit button is never pressed", { skip: SKIP }, async () => {
  server.received.length = 0;
  const { driver, close } = await open("/jobs/1");
  const r = run(driver, "/jobs/1", { deny: "you stopped the run" });
  const out = await r.done;
  assert.equal(out.status, "interrupted");
  assert.equal(server.received.length, 0);
  await close();
});

test("pressing submit with no confirmation is ambiguous, never success", { skip: SKIP }, async () => {
  const { driver, close } = await open("/jobs/silent");
  const r = run(driver, "/jobs/silent");
  const out = await r.done;
  assert.equal(out.status, "ambiguous");
  await close();
});

test("after the person passes a 'verify you are human' page, the real form is filled in", { skip: SKIP }, async () => {
  server.received.length = 0;
  const { driver, close } = await open("/jobs/interstitial");
  const r = run(driver, "/jobs/1", { answer: "continue" });
  const out = await r.done;
  assert.equal(r.ctl.asked.length, 1, "the person was asked once");
  assert.equal(out.status, "confirmed", out.message);
  assert.equal(server.received.at(-1).first_name, "Ada");
  await close();
});

test("a cursor is drawn on the page and follows the control being filled", { skip: SKIP }, async () => {
  const { driver, close, page } = await open("/jobs/1");
  await driver.type("#first_name", "Ada");
  const at = await page.evaluate(() => ({ has: !!document.getElementById("__im_cursor"), t: document.getElementById("__im_cursor")?.style.transform }));
  assert.equal(at.has, true);
  assert.match(at.t, /translate\(/);
  await close();
});

// ------------------------------------------------------------- finding the right form

test("on a careers page it presses Apply, fills the application form, and leaves the newsletter alone", { skip: SKIP }, async () => {
  server.received.length = 0;
  const { driver, close, page } = await open("/jobs/careers");
  const r = run(driver, "/jobs/careers", { job: { title: "Product Manager" } });
  const out = await r.done;
  assert.equal(out.status, "confirmed", out.message);
  assert.equal(server.received.at(-1).first_name, "Ada");
  assert.ok(!server.received.some((x) => "newsletter_email" in x), "the newsletter was not filled");
  await close();
});

test("a form that is not this job's application is handed back, not filled", { skip: SKIP }, async () => {
  server.received.length = 0;
  const { driver, close } = await open("/jobs/elsewhere");
  const r = run(driver, "/jobs/elsewhere", { job: { title: "Senior Product Manager", values: { email: "a@b.co", name: "Ada" } } });
  const out = await r.done;
  assert.equal(out.status, "handed_over");
  assert.match(out.message, /does not look like the application for Senior Product Manager/);
  assert.equal(r.ctl.authorized, 0);
  assert.equal(server.received.length, 0);
  await close();
});

test("the page check finds the role by its own words", () => {
  const rules = require("../src/auto/rules");
  assert.equal(rules.titleOnPage("Senior Product Manager (Payments)", "We are hiring a product manager for payments"), true);
  assert.equal(rules.titleOnPage("Data Engineer", "Join our talent community newsletter"), false);
});

// ------------------------------------------------------------- a modern Ashby form (from a real run)

const ASHBY_VALUES = {
  name: "Ada Obi", email: "ada@example.com", linkedin: "https://linkedin.com/in/ada",
};

test("a modern Ashby form: custom radios, Yes/No buttons and EEO questions are all answered, then submitted", { skip: SKIP }, async () => {
  server.received.length = 0;
  const { driver, close } = await open("/ashby/modern");
  const r = run(driver, "/ashby/modern", { own: [VISA], job: { ats: "ashby", values: ASHBY_VALUES } });
  const out = await r.done;
  assert.equal(out.status, "confirmed", out.message);
  const got = server.received.at(-1);
  assert.equal(got.visa, "No");
  assert.equal(got.gender, "d", "the voluntary self-identification was declined");
  assert.equal(got.veteran, "d");
  assert.equal(got.disability, "d");
  assert.equal(got.hear, "5", "how they heard: Other");
  assert.equal(got.resume.filename, "CV.pdf");
  await close();
});

test("invisible reCAPTCHA (the corner badge) asks nothing: the form is filled and sent with nobody there", { skip: SKIP }, async () => {
  server.received.length = 0;
  const { driver, close } = await open("/ashby/recaptcha");
  const scan = await driver.fnValue(require("node:fs").readFileSync(require.resolve("../src/auto/scan_form.js"), "utf8"));
  assert.equal(scan.captcha, false, "an invisible check is not a human check");
  const r = run(driver, "/ashby/recaptcha", { job: { ats: "ashby", values: ASHBY_VALUES }, own: [VISA], answer: "stop" });
  const out = await r.done;
  assert.equal(out.status, "confirmed", out.message);
  assert.deepEqual(r.ctl.asked, [], "the person was never asked for anything");
  assert.equal(server.received.at(-1).visa, "No");
  await close();
});

test("a picture puzzle that appears only on the press asks the person, then the confirmation is waited for", { skip: SKIP }, async () => {
  server.received.length = 0;
  const { driver, close, page } = await open("/ashby/puzzle");
  const events = [];
  const out = await runJob({
    page: driver,
    job: { url: server.origin + "/ashby/puzzle", ats: "ashby", values: { ...ASHBY_VALUES }, documents: { resume: doc("CV.pdf") } },
    say: async (kind) => { events.push(kind); return null; },
    authorize: async () => ({ ok: true }),
    intervene: async (reason) => { events.push("asked:" + reason); await page.evaluate(() => window.passPuzzle()); return "continue"; },
    draft: theServer([VISA]),
    limits: { submitMs: 3000 },
  });
  assert.equal(out.status, "confirmed", out.message);
  assert.ok(events.some((e) => /^asked:.*CAPTCHA/.test(e)), "the person was asked once the puzzle showed");
  assert.equal(server.received.length, 1);
  await close();
});

test("a required question that only the candidate can answer is asked for before anything is pressed", { skip: SKIP }, async () => {
  server.received.length = 0;
  const { driver, close } = await open("/ashby/modern");
  const values = { ...ASHBY_VALUES };
  const r = run(driver, "/ashby/modern", { job: { ats: "ashby", values } });
  const out = await r.done;
  assert.equal(out.status, "needs_input");
  assert.match(out.need[0].question, /visa sponsorship/i);
  assert.equal(r.ctl.authorized, 0, "submit was never pressed");
  await close();
});

test("what a question means is the server's to say: it gets the page's words, never an answer kept under a name", { skip: SKIP }, async () => {
  server.received.length = 0;
  const { driver, close } = await open("/ashby/modern");
  const asked = [];
  // an answer kept under a usual name is not put into whatever box looks like it
  const values = { ...ASHBY_VALUES, requires_sponsorship: "Yes", work_authorization: "Yes" };
  const r = run(driver, "/ashby/modern", { draft: theServer([VISA], asked), job: { ats: "ashby", values } });
  const out = await r.done;
  assert.equal(out.status, "confirmed", out.message);
  const visa = asked.find((q) => /sponsorship/i.test(q.question));
  assert.deepEqual(visa.options, ["Yes", "No"]);
  assert.ok(visa.required && visa.key && !("reason" in visa));
  assert.equal(asked[0].required, true, "the required questions are asked first");
  assert.equal(server.received.at(-1).visa, "No");
  await close();
});

test("a question goes to the server with all the page says of it", async () => {
  const rules = require("../src/auto/rules");
  const q = rules.question({ name: "k", label: "Why?", kind: "text", required: false, options: [], key: "k", section: "", help: "Briefly", itype: "text", maxlength: 200 });
  assert.deepEqual(q, { kind: "answer", field: "k", question: "Why?", required: false, options: [], key: "k", help: "Briefly", itype: "text", maxlength: 200 });
});

test("with no answer from the server an agreement box is left to the person, never ticked on a guess", { skip: SKIP }, async () => {
  server.received.length = 0;
  const { driver, close } = await open("/jobs/1");
  const values = { ...VALUES }; delete values.consent;
  const r = run(driver, "/jobs/1", { job: { values }, draft: async () => { throw new Error("offline"); } });
  const out = await r.done;
  assert.equal(out.status, "needs_input");
  assert.equal(server.received.length, 0);
  await close();
});

test("when the page says something is missing after submit, it is reported as not sent, never as unknown", { skip: SKIP }, async () => {
  server.received.length = 0;
  const { driver, close } = await open("/jobs/invisible");
  const r = run(driver, "/jobs/invisible", { job: { values: { first_name: "Ada", email: "a@b.co" } } });
  const t0 = Date.now();
  const out = await r.done;
  assert.notEqual(out.status, "ambiguous");
  assert.equal(out.status, "failed");
  assert.match(out.message, /did not accept it.*Missing entry/i);
  assert.ok(!out.sent_unknown, "nothing was sent");
  assert.ok(Date.now() - t0 < 6000, "it did not wait out the full confirmation time");
  assert.equal(server.received.length, 0);
  await close();
});

test("'Application submitted' appearing on the page counts as success", { skip: SKIP }, async () => {
  const { driver, close } = await open("/jobs/submitted");
  const out = await run(driver, "/jobs/submitted", { job: { values: { first_name: "Ada", email: "a@b.co" } } }).done;
  assert.equal(out.status, "confirmed", out.message);
  assert.match(out.message, /application submitted/i);
  await close();
});

test("words about what happens after applying, already on the page, are not taken for success", { skip: SKIP }, async () => {
  const { driver, close } = await open("/jobs/submitted?fail=1");
  const out = await run(driver, "/jobs/submitted?fail=1", { job: { values: { first_name: "Ada", email: "a@b.co" } } }).done;
  assert.equal(out.status, "ambiguous", "nothing new appeared: unknown, never success");
  await close();
});

test("a cookie notice over the form is accepted with the mouse first, and the form is then filled", { skip: SKIP }, async () => {
  server.received.length = 0;
  const { driver, close, page } = await open("/jobs/cookies");
  const r = run(driver, "/jobs/cookies");
  const out = await r.done;
  assert.equal(out.status, "confirmed", out.message);
  const got = server.received.at(-1);
  assert.equal(got.first_name, "Ada", "typing reached the form, which the notice covered");
  assert.ok(r.events.some((e) => /Accepting the cookie notice/.test(e.label || "")));
  await close();
});

test("a cookie notice that comes up late is accepted too, with its own wording", { skip: SKIP }, async () => {
  server.received.length = 0;
  const { driver, close, page } = await open("/jobs/cookies-late");
  const r = run(driver, "/jobs/cookies-late", { onSay: () => {} });
  const out = await r.done;
  assert.equal(out.status, "confirmed", out.message);
  assert.equal(server.received.at(-1).first_name, "Ada");
  await close(); void page;
});

test("a cookie notice is accepted, never rejected, and nothing else on the form is pressed", { skip: SKIP }, async () => {
  const { driver, close, page } = await open("/jobs/cookies");
  const pressed = await driver.fnValue(require("node:fs").readFileSync(require.resolve("../src/auto/banner.js"), "utf8"));
  assert.equal(pressed.text, "Accept all");
  assert.equal(await page.evaluate(() => window.__cookies), "none", "finding the button presses nothing");
  // the form's own "I agree to the privacy policy" box is not a cookie notice
  await page.evaluate(() => document.getElementById("cookie-notice").remove());
  assert.equal(await driver.fnValue(require("node:fs").readFileSync(require.resolve("../src/auto/banner.js"), "utf8")), null);
  await close();
});

test("optional fields are filled too, from what the CV and answers can honestly say", { skip: SKIP }, async () => {
  server.received.length = 0;
  const { driver, close } = await open("/jobs/1");
  const values = { ...VALUES }; delete values.linkedin; delete values.phone;
  const asked = [];
  const r = run(driver, "/jobs/1", {
    job: { values },
    draft: async (qs) => {
      asked.push(...qs.map((q) => q.field));
      return { ...(await theServer([WORK])(qs)), linkedin: "https://linkedin.com/in/ada", phone: "+234 801 000" };
    },
  });
  const out = await r.done;
  assert.equal(out.status, "confirmed", out.message);
  assert.ok(asked.includes("linkedin") && asked.includes("phone"), "the optional questions were put to the server");
  assert.ok(!asked.includes("question_1") && !asked.includes("resume"), "required and file questions are not asked twice");
  const got = server.received.at(-1);
  assert.equal(got.linkedin, "https://linkedin.com/in/ada");
  assert.equal(got.phone, "+234 801 000");
  await close();
});

test("an optional field nothing can answer is left empty, not invented", { skip: SKIP }, async () => {
  server.received.length = 0;
  const { driver, close } = await open("/jobs/1");
  const values = { ...VALUES }; delete values.linkedin; delete values.phone;
  const r = run(driver, "/jobs/1", { job: { values }, draft: theServer([WORK]) });
  const out = await r.done;
  assert.equal(out.status, "confirmed", out.message);
  const got = server.received.at(-1);
  assert.equal(got.linkedin || "", "");
  assert.equal(got.phone || "", "");
  await close();
});

// the same forms the server's own browser is tried on (backend/tests/autoapply/test_press.py)
for (const c of site.PRESS.cases) {
  test(`pressing the button: ${c.name}`, { skip: SKIP }, async () => {
    server.received.length = 0;
    const { driver, close } = await open(`/press/${c.name}`);
    const r = run(driver, `/press/${c.name}`, { job: { ats: "generic", values: { name: "Ada Obi", email: "ada@example.com" } }, answer: "away" });
    const out = await r.done;
    const want = { refused: "failed", human_check: "handed_over", flagged: "handed_over" }[c.want] || c.want;
    assert.equal(out.status, want, out.message);
    assert.equal(out.pressed, ["confirmed", "ambiguous"].includes(c.want), "whether it may have arrived");
    assert.equal(server.received.length, c.posts, "the button was pressed again");
    assert.equal(r.ctl.asked.length > 0, c.name.startsWith("puzzle") || ["code", "sealed-check"].includes(c.name));
    if (c.want === "human_check") assert.equal(out.away, true);
    await close();
  });
}

test("with nobody watching the network, a complaint after the press is not called a refusal", { skip: SKIP }, async () => {
  const { driver, close } = await open("/press/held", { unwatched: true });
  const out = await run(driver, "/press/held", { job: { ats: "generic", values: { name: "Ada Obi", email: "ada@example.com" } } }).done;
  assert.equal(out.status, "ambiguous");
  assert.equal(out.seen.requests, null);
  await close();
});
