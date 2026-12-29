// The workspace, on the panel's side: opens the employer's page in its own view, drives it, asks
// the person when something needs them, and answers the panel's controls. Port of the
// non-window parts of desktop/src/workspace.js (the window itself, the employer's view and its
// restrictions are in Rust: src-tauri/src/autoapply.rs).
import { makeWebDriver } from "./driver.web.js";

const LOAD_MS = 30_000;
const PERSON_MS = 10 * 60_000; // how long a check waits for the person before being handed back
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function createWorkspace({ invoke, api, log = () => {} }) {
  let drv = null;
  let person = null; // { reason, resolve }

  /** One browser-protocol command on the employer's page. */
  const send = async (method, params = {}) => {
    const text = await invoke("aa_cdp", { method, params: JSON.stringify(params) });
    return text ? JSON.parse(text) : {};
  };
  const evalNow = async (expression) => {
    const r = await send("Runtime.evaluate", { expression, returnByValue: true });
    return r && r.result ? r.result.value : undefined;
  };

  async function loadJob(url) {
    const nav = await send("Page.navigate", { url });
    if (nav.errorText) throw new Error(nav.errorText);
    const until = Date.now() + LOAD_MS;
    for (;;) {
      // a refused address leaves the page on about:blank, which is "complete": look at where it is
      const where = await evalNow("location.href + ' ' + document.readyState").catch(() => "");
      if (typeof where === "string" && !where.startsWith("about:blank") && where.endsWith(" complete")) break;
      if (Date.now() > until) throw new Error("The page did not load in time.");
      await sleep(250);
    }
    // forms drawn by script finish filling in a moment after the page loads
    for (let i = 0; i < 30; i++) {
      const has = await evalNow("!!document.querySelector('input, select, textarea')").catch(() => false);
      if (has) break;
      await sleep(500);
    }
    await sleep(1500);
  }

  const workspace = {
    async open(job) {
      log("open requested");
      await workspace.finish();
      await invoke("aa_employer_open");
      await send("Page.enable");
      drv = makeWebDriver(send, invoke, { events: async () => JSON.parse(await invoke("aa_net_events")) });
      log("opening", job.url);
      await loadJob(job.url);
      drv.invalidate();
      log("opened");
    },
    async driver() { return drv; },
    askPerson(reason, getCommand, passed) {
      return new Promise((resolve) => {
        const done = (what) => { clearInterval(watch); clearTimeout(limit); person = null; resolve(what); };
        person = { reason, resolve: done };
        const watch = setInterval(() => { const c = getCommand(); if (c === "stop") done("stop"); else if (c === "skip") done("skip"); }, 1000);
        const limit = setTimeout(() => done("away"), PERSON_MS); // it keeps its place and comes back
        if (passed) passed.then(() => { if (person && person.resolve === done) done("continue"); });
        invoke("aa_ws_attention").catch(() => {});
      });
    },
    async finish() {
      if (person) person.resolve("away");
      if (drv) {
        const d = drv;
        drv = null;
        // nothing the employer stored stays behind
        await send("Network.clearBrowserCookies").catch(() => {});
        await send("Network.clearBrowserCache").catch(() => {});
        d.close();
      }
      await invoke("aa_employer_close").catch(() => {});
    },
  };

  // every control answers { ok, message } so the panel can say what happened (or why not)
  const said = (e) => ({
    ok: false,
    message: (e && e.body && e.body.error && e.body.error.message) || (e && e.message) || "That did not work. Try again.",
  });
  const bridge = {
    snapshot: async () => ({ view: await api.get("/autoapply/run"), person: person ? person.reason : null }),
    control: async (action) => {
      if (!["pause", "resume", "skip", "stop", "start"].includes(action)) return null;
      try {
        await api.post(`/autoapply/run/${action}`);
        // a skip or stop while the person is being asked takes effect at once
        if (person && (action === "skip" || action === "stop")) person.resolve(action);
        return { ok: true };
      } catch (err) { return said(err); }
    },
    retryFailed: async () => {
      try { return { ok: true, result: await api.post("/autoapply/applications/retry-failed", {}) }; }
      catch (err) { return said(err); }
    },
    speed: async (speed) => {
      if (!["slow", "normal", "fast"].includes(speed)) return null;
      try { await api.put("/autoapply/run/settings", { speed }); return { ok: true }; }
      catch (err) { return said(err); }
    },
    answer: (what) => { if (person) person.resolve(what === "continue" ? "continue" : "skip"); },
  };
  return { workspace, bridge };
}
