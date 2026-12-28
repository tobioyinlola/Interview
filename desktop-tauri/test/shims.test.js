"use strict";
// The page-side stand-ins for Node's modules behave like the real ones for what the engine uses.
const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { pathToFileURL } = require("node:url");

const shim = (n) => pathToFileURL(path.join(__dirname, "..", "workspace", "src", "shims", `${n}.js`)).href;
const wsGuard = require("../workspace/auto/guard.js");

test("the page's SHA-256 matches Node's for every length around the block edges", async () => {
  const { createHash } = await import(shim("crypto"));
  for (const n of [0, 1, 3, 55, 56, 57, 63, 64, 65, 119, 120, 128, 1000, 70_000]) {
    const bytes = crypto.randomBytes(n);
    assert.equal(createHash("sha256").update(bytes).digest("hex"), crypto.createHash("sha256").update(bytes).digest("hex"), `length ${n}`);
  }
  assert.equal(createHash("sha256").update("a").update("bc").digest("hex"), crypto.createHash("sha256").update("abc").digest("hex"));
  assert.equal(createHash("sha256").update(JSON.stringify([["x", "text", true, []]])).digest("hex"),
    crypto.createHash("sha256").update(JSON.stringify([["x", "text", true, []]])).digest("hex"));
});

test("random ids are hex of the right length and differ", async () => {
  const { randomBytes } = await import(shim("crypto"));
  const a = randomBytes(12).toString("hex");
  assert.match(a, /^[0-9a-f]{24}$/);
  assert.notEqual(a, randomBytes(12).toString("hex"));
});

test("Buffer.from(base64) gives the same bytes", async () => {
  const { Buffer: Shim } = await import(shim("buffer"));
  const bytes = crypto.randomBytes(300);
  assert.deepEqual(Buffer.from(Shim.from(bytes.toString("base64"), "base64")), bytes);
});

test("address syntax rules work with the page's net stand-in", async () => {
  const net = await import(shim("net"));
  for (const [s, v] of [["127.0.0.1", 4], ["8.8.8.8", 4], ["256.1.1.1", 0], ["::1", 6], ["2606:4700::1111", 6], ["jobs.lever.co", 0], ["1.2.3", 0]])
    assert.equal(net.isIP(s), require("node:net").isIP(s), s);
  assert.equal(net.isIP("::1"), 6);
  // the guard's address rules give the same answers with Node's own net
  assert.equal(wsGuard.syntaxAllowed("https://jobs.lever.co/x"), true);
  assert.equal(wsGuard.syntaxAllowed("https://127.0.0.1/x"), false);
});

test("the built page has no Node left in it", () => {
  const dist = fs.mkdtempSync(path.join(os.tmpdir(), "im-ws-build-"));
  try {
    execFileSync("node", [path.join(__dirname, "..", "workspace", "build.mjs"), dist], { stdio: "pipe" });
    const js = fs.readFileSync(path.join(dist, "workspace", "workspace.js"), "utf8");
    assert.ok(!/require\(["']node:/.test(js), "a node: require is left in the page");
    assert.ok(!/\bprocess\.(env|platform)/.test(js));
    assert.ok(js.includes("__im") && js.includes("aa_cdp"), "the engine and the commands are in it");
    const engine = fs.readFileSync(path.join(__dirname, "..", "workspace", "auto", "engine.js"), "utf8");
    const built = fs.readFileSync(path.join(__dirname, "..", "workspace", "build.mjs"), "utf8");
    for (const [, f] of engine.matchAll(/read\("([\w.]+)"\)/g)) assert.ok(built.includes(`"${f}"`), `${f} is not built into the page`);
    const html = fs.readFileSync(path.join(dist, "workspace", "index.html"), "utf8");
    assert.match(html, /<script src="workspace\.js"><\/script>/);
    assert.match(html, /script-src 'self'/);
  } finally { fs.rmSync(dist, { recursive: true, force: true }); }
});
