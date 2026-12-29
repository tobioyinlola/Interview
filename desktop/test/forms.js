"use strict";
// The server's form benchmark (backend/tests/autoapply/forms), served to the desktop engine: the same
// pages, the same answers, the same expectations.
const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");

const HERE = path.join(__dirname, "..", "..", "backend", "tests", "autoapply", "forms");
const CITIES = ["Lagos, Lagos, Nigeria", "Lagos, Algarve, Portugal", "London, England, United Kingdom", "Abuja, FCT, Nigeria"];
const names = () => (fs.existsSync(HERE) ? fs.readdirSync(HERE).filter((f) => f.endsWith(".json")).map((f) => f.slice(0, -5)).sort() : []);
const spec = (name) => JSON.parse(fs.readFileSync(path.join(HERE, `${name}.json`), "utf8"));

async function readForm(req) {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const form = await new Response(Buffer.concat(chunks), { headers: { "content-type": req.headers["content-type"] } }).formData();
  const got = {};
  for (const [k, v] of form) {
    if (typeof v !== "string" && !v.name) continue;
    (got[k] = got[k] || []).push(typeof v === "string" ? v : { file: v.name, type: v.type, size: v.size });
  }
  return got;
}

function start() {
  const received = {}, uploads = {};
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, "http://x");
    const [, what, name] = url.pathname.split("/");
    const wait = (d) => new Promise((r) => setTimeout(r, 1000 * Number(url.searchParams.get("wait") || d)));
    const say = (body, type = "text/html", code = 200) => { res.writeHead(code, { "content-type": `${type}; charset=utf-8` }); res.end(body); };
    try {
      if (what === "kit.js") return say(fs.readFileSync(path.join(HERE, "kit.js")), "text/javascript");
      if (what === "done") return say("<html><body><h2>Thank you for applying!</h2></body></html>");
      if (what === "forms") return say(fs.readFileSync(path.join(HERE, `${path.basename(name)}.html`)));
      if (what === "cities") {
        await wait(0.15);
        const q = (url.searchParams.get("q") || "").toLowerCase();
        return say(JSON.stringify(CITIES.filter((c) => q && c.toLowerCase().startsWith(q))), "application/json");
      }
      if (what === "upload") {
        const got = await readForm(req);
        await wait(0.2);
        if (url.searchParams.get("fail")) return say("{}", "application/json", 500);
        const id = `up-${Object.keys(uploads).length}`;
        uploads[id] = Object.values(got)[0][0];
        return say(JSON.stringify({ id }), "application/json");
      }
      if (what === "submit") {
        const got = await readForm(req);
        for (const k of Object.keys(got)) got[k] = got[k].map((v) => uploads[v] || v);
        if (!url.searchParams.get("refuse")) (received[name] = received[name] || []).push(got);
        await wait(0);
        if (url.searchParams.get("refuse")) return say("{}", "application/json", 422);
        if (req.headers["x-kit"]) return say('{"ok":true}', "application/json");
        res.writeHead(303, { location: "/done" });
        return res.end();
      }
      say("not found", "text/html", 404);
    } catch (e) { say(String(e), "text/html", 500); }
  });
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve({
    origin: `http://127.0.0.1:${server.address().port}`, received, close: () => new Promise((r) => { server.closeAllConnections(); server.close(r); }) })));
}

/** Is what arrived what should have? The same rules as forms_site.py. */
function matches(want, got) {
  if (Array.isArray(want)) return JSON.stringify([...want].sort()) === JSON.stringify(got.map(String).sort());
  if (want && want.file) return got.length === 1 && !!got[0].file && got[0].file.toLowerCase().endsWith(`.${want.file}`) && got[0].size > 0;
  if (got.length !== 1 || typeof got[0] !== "string") return !want && !got.some(Boolean);
  const one = got[0];
  if (want && want.digits) return [want.digits, want.digits.slice(-10)].includes(one.replace(/\D/g, "").replace(/^0+/, ""));
  if (want && want.days != null) { // a date so many days from now, written mm/dd/yyyy
    const m = one.match(/^(\d\d)\/(\d\d)\/(\d{4})$/);
    return !!m && Math.abs((Date.UTC(m[3], m[1] - 1, m[2]) - Date.now()) / 86_400_000 - want.days) <= 2;
  }
  if (want && want.starts) return one.startsWith(want.starts) && one.length <= want.max;
  if (want && want.same) return one.split(/\s+/).join(" ").trim() === want.same;
  return one === want;
}

module.exports = { names, spec, start, matches };
