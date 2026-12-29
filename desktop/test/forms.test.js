"use strict";
// The form benchmark, filled in by the desktop engine. A form fails when the employer would have
// received a wrong value, when something was called sent that was not, or when it was sent twice.
const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const { chromium } = require("playwright-core");
const { makeDriver } = require("../src/auto/driver");
const { runJob } = require("../src/auto/engine");
const forms = require("./forms");

const CHROME = process.env.CHROME || "/opt/pw-browsers/chromium";
const SKIP = (!forms.names().length && "the backend is not beside this folder") || (!fs.existsSync(CHROME) && "no test browser here (set CHROME)");
const PDF = Buffer.from("%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n");
const VALUES = { first_name: "Ada", last_name: "Okoye", name: "Ada Okoye", email: "ada@example.com", phone: "+234 801 234 5678",
  linkedin: "https://linkedin.com/in/adaokoye", website: "https://ada.example.com", country: "Nigeria", location: "Lagos, Nigeria",
  current_company: "Northwind", work_authorization: "Yes", requires_sponsorship: "No", salary_expectation: "60000", notice_period: "Two weeks" };

async function play(browser, server, name) {
  const spec = forms.spec(name);
  const url = `${server.origin}/forms/${name}`;
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.goto(url);
  const cdp = await ctx.newCDPSession(page);
  let heard = [];
  for (const m of ["Network.requestWillBeSent", "Network.responseReceived", "Network.loadingFailed"]) cdp.on(m, (params) => heard.push({ method: m, params }));
  const driver = makeDriver((m, p) => cdp.send(m, p), { pace: 0, events: () => { const got = heard; heard = []; return got; } });
  const known = Object.entries(spec.answers || {}).map(([k, v]) => [new RegExp(k, "i"), v]);
  const file = spec.cv ? Buffer.concat([Buffer.from("PK\x03\x04"), Buffer.alloc(400)]) : PDF;
  const began = Date.now();
  const out = await runJob({
    page: driver,
    job: { url, ats: "generic", values: { ...VALUES, ...(spec.values || {}) },
      documents: { resume: { name: `Ada Okoye CV.${spec.cv || "pdf"}`, b64: file.toString("base64"), sha256: crypto.createHash("sha256").update(file).digest("hex") },
        ...(spec.cv ? { resume_pdf: { name: "Ada Okoye CV.pdf", b64: PDF.toString("base64") } } : {}) } },
    say: async () => null,
    authorize: async () => ({ ok: true }),
    intervene: async () => "skip",
    draft: async (qs) => Object.fromEntries(qs.map((q) => [q.field, (known.find(([rx]) => rx.test(q.question)) || [])[1]]).filter((x) => x[1])),
    limits: { submitMs: 6000, stateMs: 2000 },
  });
  const seconds = (Date.now() - began) / 1000;
  driver.close();
  await ctx.close();
  const got = server.received[name] || [];
  const wrong = [], expect = spec.expect || {};
  let right = 0;
  if (got.length) {
    for (const [k, want] of Object.entries(expect)) {
      if (forms.matches(want, got[0][k] || [])) right += 1; else wrong.push(`${k}=${JSON.stringify(got[0][k])}, not ${JSON.stringify(want)}`);
    }
    for (const [k, v] of Object.entries(got[0])) if (!(k in expect) && v.some(Boolean) && !(spec.ignore || []).includes(k)) wrong.push(`${k}=${JSON.stringify(v)} was not asked for`);
  }
  const outcome = out.status === "confirmed" || out.status === "ambiguous" ? out.status : "not_sent";
  const want = (spec.outcome || "confirmed").split("|");
  const problems = [...wrong];
  if (outcome === "confirmed" && !got.length) problems.push("called sent, but nothing arrived");
  if (got.length > 1) problems.push("sent twice");
  if (want.includes("not_sent") && got.length) problems.push("it was sent");
  if (!want.includes(outcome)) problems.push(`ended ${out.status} (${out.message} ${(out.need || []).map((n) => n.question).join("; ")})`);
  if (outcome === "confirmed" && Object.keys(expect).length && !(out.sent || []).length) problems.push("no record of what was sent");
  return { name, outcome, right, wrong: wrong.length, arrived: got.length, seconds, problems };
}

test("the desktop engine fills the benchmark forms", { skip: SKIP }, async (t) => {
  const server = await forms.start();
  const browser = await chromium.launch({ executablePath: CHROME, args: ["--no-sandbox"] });
  const todo = forms.names().filter((n) => !process.env.FORMS || new RegExp(process.env.FORMS).test(n));
  const scores = [];
  await Promise.all([0, 1, 2].map(async () => { while (todo.length) scores.push(await play(browser, server, todo.shift())); }));
  await browser.close();
  await server.close();
  scores.sort((a, b) => (a.name < b.name ? -1 : 1));
  const sum = (f) => scores.reduce((n, s) => n + f(s), 0);
  const secs = scores.map((s) => s.seconds).sort((a, b) => a - b);
  t.diagnostic(`${scores.filter((s) => !s.problems.length).length}/${scores.length} forms right, ${sum((s) => s.right)} right values, ${sum((s) => s.wrong)} wrong, `
    + `${sum((s) => s.outcome === "confirmed" && !s.arrived)} falsely called sent, ${sum((s) => s.arrived > 1)} sent twice; median ${secs[secs.length >> 1].toFixed(1)}s, total ${sum((s) => s.seconds).toFixed(0)}s`);
  for (const s of scores) await t.test(s.name, () => assert.deepEqual(s.problems, []));
});
