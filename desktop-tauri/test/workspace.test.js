"use strict";
// The Auto-Apply panel page, built exactly as shipped, run in a real browser. A stand-in for the
// app's Rust side answers the panel's commands (open the employer's view, send a protocol command,
// write a document to disk); the employer is a fixture site on this machine. Two jobs are handed
// out by a mock API: a real-looking form that is filled and confirmed, and a hostile page.
// No real application is submitted anywhere.
const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { chromium } = require("playwright-core");
const site = require("./site");

const CHROME = process.env.CHROME || (fs.existsSync("/opt/pw-browsers/chromium") ? "/opt/pw-browsers/chromium" : chromium.executablePath());
const SKIP = !fs.existsSync(CHROME) && "no test browser here (set CHROME)";
const PDF = Buffer.from("%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n");
const sha = crypto.createHash("sha256").update(PDF).digest("hex");
const VALUES = {
  first_name: "Ada", last_name: "Obi", email: "ada@example.com", country: "Nigeria", question_1: "I love the product.",
  work_authorization: "Yes", veteran: "I am not a veteran", consent: "yes",
};

test("the panel page runs the shared engine end to end", { skip: SKIP, timeout: 180_000 }, async (t) => {
  // the page, built as it ships
  const dist = fs.mkdtempSync(path.join(os.tmpdir(), "im-ws-test-"));
  execFileSync("node", [path.join(__dirname, "..", "workspace", "build.mjs"), dist], { stdio: "pipe" });
  const files = path.join(dist, "workspace");
  const panelServer = http.createServer((req, res) => {
    const name = req.url === "/" || req.url.startsWith("/index") ? "index.html" : "workspace.js";
    res.writeHead(200, { "content-type": name.endsWith(".js") ? "text/javascript" : "text/html" });
    res.end(fs.readFileSync(path.join(files, name)));
  });
  await new Promise((r) => panelServer.listen(0, "127.0.0.1", r));

  const employer = await site.start();
  const host = new URL(employer.origin).host;
  const calls = [];
  const jobs = [
    { attempt_id: "11111111-1111-1111-1111-111111111111", application_id: "a", url: `${employer.origin}/jobs/1`, company: "Acme", title: "PM", ats: "greenhouse",
      values: VALUES, documents: { resume: { name: "CV.pdf", b64: PDF.toString("base64"), sha256: sha } }, cv_version: "v1" },
    { attempt_id: "22222222-2222-2222-2222-222222222222", application_id: "b", url: `${employer.origin}/jobs/probe`, company: "Probe", title: "X", ats: "generic", values: {}, documents: {} },
  ];
  let served = 0;
  const view = { state: "running", speed: "normal", execution_mode: "auto", forms_run_on: "desktop", desktop_open: true, executors: [],
    counters: { queued: 2, verified: 0, verified_today: 0, failed: 0, skipped: 0, needs_you: 0 }, current: null, events: [], last_seq: 0 };
  const api = http.createServer((req, res) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      res.setHeader("access-control-allow-origin", "*");
      res.setHeader("access-control-allow-headers", "*");
      if (req.method === "OPTIONS") { res.statusCode = 204; return res.end(); }
      const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString()) : null;
      const p = req.url.replace(/^\/api\/autoapply/, "");
      calls.push({ p, auth: req.headers.authorization, body });
      res.setHeader("content-type", "application/json");
      if (p === "/run") return res.end(JSON.stringify(view));
      if (p === "/desktop/register") return res.end(JSON.stringify({ stopped: false, forms_here: true }));
      if (p === "/desktop/claim") return res.end(JSON.stringify({ job: served < jobs.length ? jobs[served++] : null }));
      if (p.endsWith("/events")) return res.end(JSON.stringify({ command: null }));
      if (p.endsWith("/dispatch")) return res.end(JSON.stringify({ ok: true }));
      if (p.endsWith("/answers")) { // only the server says what a question means
        const said = (q) => (/legally authorized to work in the US/i.test(q.question) || /privacy policy/i.test(q.question) ? "Yes" : undefined);
        return res.end(JSON.stringify({ answers: Object.fromEntries(body.questions.map((q) => [q.field, said(q)]).filter(([, v]) => v)) }));
      }
      if (p.endsWith("/result")) return res.end(JSON.stringify({ state: "sent" }));
      res.statusCode = 404; res.end("{}");
    });
  });
  await new Promise((r) => api.listen(0, "127.0.0.1", r));
  const apiOrigin = `http://127.0.0.1:${api.address().port}`;

  const browser = await chromium.launch({ executablePath: CHROME, args: ["--no-sandbox"] });
  t.after(async () => { await browser.close(); api.close(); panelServer.close(); await employer.close(); fs.rmSync(dist, { recursive: true, force: true }); });

  // ---- a stand-in for the Rust commands (src-tauri/src/autoapply.rs)
  const log = [];
  let emp = null; // { ctx, page, cdp }
  let docsDir = null;
  const commands = {
    aa_ws_config: async () => ({ token: "test-token", base: apiOrigin, name: "Test PC", platform: "windows", version: "9.9.9", allowHttpHosts: [host] }),
    aa_ws_attention: async () => { log.push("attention"); },
    aa_employer_open: async () => {
      if (emp) await emp.ctx.close();
      const ctx = await browser.newContext(); // a fresh, empty profile each time
      const page = await ctx.newPage();
      emp = { ctx, page, cdp: await ctx.newCDPSession(page), net: [] };
      for (const method of ["Network.requestWillBeSent", "Network.responseReceived", "Network.loadingFailed"])
        emp.cdp.on(method, (params) => emp.net.push({ method, params }));
      log.push("employer-open");
    },
    aa_employer_close: async () => { if (emp) { await emp.ctx.close(); emp = null; log.push("employer-close"); } },
    aa_cdp: async ({ method, params }) => JSON.stringify(await emp.cdp.send(method, JSON.parse(params))),
    aa_net_events: async () => { log.push("net-events"); return JSON.stringify(emp.net.splice(0)); },
    aa_temp_file: async ({ name, data }) => {
      docsDir = docsDir || fs.mkdtempSync(path.join(os.tmpdir(), "im-docs-"));
      const f = path.join(docsDir, path.basename(name));
      fs.writeFileSync(f, Buffer.from(data, "base64"));
      log.push(`file:${path.basename(name)}`);
      return f;
    },
    aa_temp_clear: async () => { if (docsDir) { fs.rmSync(docsDir, { recursive: true, force: true }); docsDir = null; log.push("docs-cleared"); } },
  };
  const panelCtx = await browser.newContext();
  const panel = await panelCtx.newPage();
  const errors = [];
  panel.on("pageerror", (e) => errors.push(e.message));
  await panel.exposeFunction("__invoke", async (cmd, args) => {
    if (!commands[cmd]) throw new Error(`unknown command ${cmd}`);
    return commands[cmd](args || {});
  });
  await panel.addInitScript(() => { window.__TAURI__ = { core: { invoke: (c, a) => window.__invoke(c, a) } }; });
  await panel.goto(`http://127.0.0.1:${panelServer.address().port}/`);

  const results = () => calls.filter((c) => c.p.endsWith("/result"));
  const t0 = Date.now();
  while (results().length < 2 && Date.now() - t0 < 120_000) await new Promise((r) => setTimeout(r, 500));
  assert.deepEqual(errors, [], "the panel page raised no errors");

  const [r1, r2] = results();
  await t.test("two results arrived", () => assert.equal(results().length, 2));
  await t.test("the form was confirmed by the employer's own words", () => {
    assert.equal(r1.body.status, "confirmed");
    assert.match(r1.body.evidence, /Thank you for applying/);
    assert.equal(r1.body.documents[0].sha256, sha, "the page computed the same checksum as the server");
  });
  await t.test("the employer received the answers and the exact CV", () => {
    const got = employer.received.find((x) => x.first_name === "Ada");
    assert.ok(got, "no submission");
    assert.equal(got.question_1, "I love the product.");
    assert.equal(got.resume.filename, "CV.pdf");
    assert.equal(got.resume.size, PDF.length);
  });
  await t.test("the check with the server came before the result", () => {
    const order = calls.map((c) => c.p.split("/").pop());
    assert.ok(order.indexOf("dispatch") < order.indexOf("result"));
  });
  await t.test("the token only ever went to the API", () => assert.ok(calls.every((c) => !c.auth || c.auth === "Bearer test-token")));
  await t.test("the hostile page was handed back, not filled in", () => assert.equal(r2.body.status, "needs_input"));
  await t.test("the hostile page saw no app, no node, no panel", () => {
    const probe = employer.received.probe;
    assert.ok(probe, "the page did not report");
    assert.deepEqual([probe.desktop, probe.workspace, probe.req, probe.proc], ["undefined", "undefined", "undefined", "undefined"]);
  });
  await t.test("each application had a fresh employer view and left nothing behind", () => {
    assert.equal(log.filter((x) => x === "employer-open").length, 2);
    assert.ok(log.includes("employer-close") && log.includes("docs-cleared"));
    assert.ok(log.includes("file:CV.pdf"));
    assert.ok(log.filter((x) => x === "net-events").length >= 2, "the press was watched");
  });
  await t.test("every application reported its progress", () => assert.ok(calls.some((c) => c.p.endsWith("/events") && c.body.events.length)));
  await t.test("the panel shows what the server says", async () => {
    await panel.waitForFunction(() => document.getElementById("c-queued") && document.getElementById("c-queued").textContent === "2", null, { timeout: 10_000 });
    assert.equal(await panel.locator("#stateText").innerText(), "Running");
  });
});
