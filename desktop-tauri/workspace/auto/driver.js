"use strict";
// Drives one page through the browser's own protocol (CDP). `send(method, params)` is all it needs,
// so the same code runs on an Electron view's debugger in the app and on a test browser. With
// `opts.events()` (the protocol events since it was last called) it can also say what the page sent.
//
// Everything that reads the page runs in an isolated JavaScript world; typing, clicks and uploads
// are real input events from outside the page, as a person's would be.
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const crypto = require("node:crypto");
const lib = fs.readFileSync(path.join(__dirname, "page_lib.js"), "utf8");
const STATE = fs.readFileSync(path.join(__dirname, "page_state.js"), "utf8"); // the server's own

const WORLD = "interviewmeet-automation";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function makeDriver(send, opts = {}) {
  let contextId = null;
  let inside = null; // the frame being worked in, when the form stands in one
  let libReady = false;
  const pace = opts.pace == null ? 280 : opts.pace; // so a person can follow what is happening
  const tmp = opts.tmpDir || fs.mkdtempSync(path.join(os.tmpdir(), "im-docs-"));

  async function world() {
    if (contextId) return contextId;
    const frameId = inside || (await send("Page.getFrameTree", {})).frameTree.frame.id;
    const w = await send("Page.createIsolatedWorld", { frameId, worldName: WORLD });
    contextId = w.executionContextId;
    libReady = false;
    return contextId;
  }

  async function raw(expression) {
    const id = await world();
    const r = await send("Runtime.evaluate", { expression, contextId: id, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) {
      const msg = (r.exceptionDetails.exception && r.exceptionDetails.exception.description) || r.exceptionDetails.text;
      const err = new Error(String(msg).slice(0, 300));
      err.page = true;
      throw err;
    }
    return r.result.value;
  }

  /** Evaluate in the isolated world. A navigation destroys the world: make a new one and retry once. */
  async function ev(expression) {
    for (let attempt = 0; ; attempt++) {
      try {
        if (!libReady) { await raw(lib); libReady = true; }
        return await raw(expression);
      } catch (e) {
        const gone = /context|Cannot find|destroyed|navigat|Target closed/i.test(String(e && e.message));
        if (!gone || attempt >= 2) throw e;
        contextId = null; libReady = false;
        await sleep(150);
      }
    }
  }
  const call = (fn, ...args) => ev(`__im.${fn}(${args.map((a) => JSON.stringify(a === undefined ? null : a)).join(",")})`);
  const fnValue = (src) => ev(`(${src})()`);

  /** Move the visible cursor to the control and outline it, then give the eye time to follow. */
  async function show(sel, which, at) {
    try {
      await call("mark", at.x, at.y);
      await call("outline", sel, which == null ? "first" : which);
    } catch { /* decoration only */ }
    await sleep(pace);
  }

  /** Where the frame being worked in stands on the page. */
  async function offset() {
    if (!inside) return [0, 0];
    const { backendNodeId } = await send("DOM.getFrameOwner", { frameId: inside });
    const { model } = await send("DOM.getBoxModel", { backendNodeId });
    return [model.content[0], model.content[1]];
  }
  async function clickAt(cx, cy) {
    const [dx, dy] = await offset();
    const x = cx + dx, y = cy + dy;
    await send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
    try {
      await send("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", clickCount: 1 });
      await send("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", clickCount: 1 });
    } catch (e) { throw maybePressed(e); }
  }
  /** The click may have happened although no answer came back (the page went away with it). */
  const maybePressed = (e) => { const err = e instanceof Error ? e : new Error(String(e)); err.pressed = true; return err; };

  // --- what the page sends, for the judge
  let net = null; // requestId -> { method, url, status, kind }, in order; null when nobody is watching
  let mainFrame = null;
  const when = new WeakMap(); // what was sent -> when
  const asked = new Map(); // requestId -> when, for what is still on its way
  async function pull() {
    for (const { method, params: p } of (await opts.events()) || []) {
      if (method === "Network.requestWillBeSent") {
        if (["XHR", "Fetch", "Script", "Document"].includes(p.type)) asked.set(p.requestId, Date.now());
        const was = net.get(p.requestId);
        if (was) { // sent on to another address: the first one has been answered
          if (p.redirectResponse) was.status = p.redirectResponse.status;
          net.delete(p.requestId);
          net.set(`${p.requestId} ${net.size}`, was);
        }
        const main = p.type === "Document" && (!mainFrame || p.frameId === mainFrame);
        net.set(p.requestId, { method: p.request.method, url: String(p.request.url).slice(0, 500), status: null,
          kind: main ? "document" : ["Ping", "CSPViolationReport", "Preflight"].includes(p.type) ? "ping" : "fetch" });
        when.set(net.get(p.requestId), Date.now());
      } else asked.delete(p.requestId);
      if (method === "Network.responseReceived" && net.has(p.requestId)) {
        net.get(p.requestId).status = p.response.status;
      } else if (method === "Network.loadingFailed" && net.has(p.requestId)) {
        const r = net.get(p.requestId);
        if (!r.status) r.status = 0;
      }
    }
  }

  /** Scroll the control into view (smoothly, when a person is watching) and say where it is now. */
  async function reach(sel, which, text) {
    if (!pace) return call("locate", sel, which, text, false);
    const first = await call("locate", sel, which, text, true);
    if (!first) return null;
    await sleep(Math.min(450, pace + 150)); // let the smooth scroll finish
    return call("locate", sel, which, text, false);
  }

  /** Type as a person would be seen to: a few letters at a time, about 1.5 seconds at most per box. */
  async function typeOut(text) {
    if (!pace || text.length <= 1) { await send("Input.insertText", { text }); return; }
    const each = Math.max(12, Math.round(pace / 8)); // ~35 ms a letter at normal speed
    const steps = Math.min(text.length, Math.max(1, Math.floor(1500 / each)));
    const size = Math.ceil(text.length / steps);
    for (let i = 0; i < text.length; i += size) {
      await send("Input.insertText", { text: text.slice(i, i + size) });
      await sleep(each);
    }
  }

  const d = {
    ev, call, fnValue,
    sleep,
    invalidate() { contextId = null; libReady = false; },
    url: async () => (await fnValue(STATE)).url,
    state: () => fnValue(STATE),
    /** start listening to what the page sends, from now on */
    async watch() {
      net = null;
      if (!opts.events) return;
      try {
        await send("Network.enable", { maxPostDataSize: 1 });
        mainFrame = (await send("Page.getFrameTree", {})).frameTree.frame.id;
        await opts.events(); // what came before does not count
        net = new Map();
        asked.clear();
      } catch { net = null; }
    },
    /** what it has sent since, or null when that cannot be known */
    async sent() {
      if (!net) return null;
      try { await pull(); } catch { net = null; return null; }
      return [...net.values()];
    },
    /** is the page still waiting for one of its servers? One open for longer than `oldest` is a live
     *  channel, and does not count. */
    async busy(oldest = 8000) {
      if (!net) return false;
      try { await pull(); } catch { return false; }
      return [...asked.values()].some((at) => Date.now() - at < oldest);
    },
    /** did the site turn down a file since then? */
    async uploadRefused(since) {
      if (!net) return false;
      try { await pull(); } catch { return false; }
      return [...net.values()].some((r) => when.get(r) >= since && ["POST", "PUT", "PATCH"].includes(r.method) && r.status !== null && (r.status >= 400 || r.status === 0)
        && /upload|file|attach|resume|\bcv\b|document|s3[.-]|storage/i.test(r.url));
    },
    /** the frames of this page that can be read from it: [{id, url}] */
    async frames() {
      const { frameTree } = await send("Page.getFrameTree", {});
      return (frameTree.childFrames || []).map((f) => ({ id: f.frame.id, url: f.frame.url }));
    },
    /** work in this frame from now on (null: the page itself) */
    enter(id) { inside = id; contextId = null; libReady = false; },
    count: (sel) => call("count", sel),
    visible: async (sel) => { try { return !!(await call("visible", sel)); } catch { return false; } },
    /** a real click on a control, found by selector (and exact text, for rows of buttons) */
    async click(sel, which, text) {
      const at = await reach(sel, which == null ? "first" : which, text || null);
      if (!at) throw new Error("not found");
      await show(sel, which, at);
      if (!at.w || !at.h) return d.clickScript(sel, which === "last" ? (await call("count", sel)) - 1 : which == null || which === "first" ? 0 : which);
      await clickAt(at.x, at.y);
    },
    async clickScript(sel, which) {
      await ev("1"); // the reading code is in place: the press itself is made once, never repeated
      let did;
      try { did = await raw(`__im.jsClick(${JSON.stringify(sel)},${JSON.stringify(which || 0)})`); }
      catch (e) { throw maybePressed(e); }
      if (!did) throw new Error("not found");
    },
    /** type into a text box: focus it, empty it, insert the text as typed input */
    async type(sel, text) {
      const at = await reach(sel, "first", null);
      if (!at) throw new Error("not found");
      await show(sel, "first", at);
      await clickAt(at.x, at.y).catch(() => {});
      await call("clear", sel);
      await typeOut(String(text));
    },
    /** type to search an open list: no click, which would close it */
    async typeHere(sel, text) {
      await call("clear", sel);
      if (text) await typeOut(String(text));
    },
    async setDate(sel, v) {
      const at = await reach(sel, "first", null);
      if (at) await show(sel, "first", at);
      if (!(await call("setDate", sel, v))) throw new Error("not found");
    },
    async select(sel, label) {
      const at = await reach(sel, "first", null);
      if (at) await show(sel, "first", at);
      if (!(await call("select", sel, label))) throw new Error("not found");
    },
    async press(key) {
      const code = { Escape: 27, Enter: 13, Tab: 9, Home: 36, ArrowRight: 39 }[key] || 0;
      await send("Input.dispatchKeyEvent", { type: "keyDown", key, windowsVirtualKeyCode: code });
      await send("Input.dispatchKeyEvent", { type: "keyUp", key, windowsVirtualKeyCode: code });
    },
    /** attach a document to a file input. The browser needs a real file: it is written to a private
     *  temporary folder, handed over, and deleted when the application ends. */
    async setFile(sel, name, bytes) {
      const dir = path.join(tmp, crypto.randomBytes(6).toString("hex"));
      fs.mkdirSync(dir, { mode: 0o700 });
      const file = path.join(dir, name.replace(/[^\w. -]+/g, "_")); // the employer sees the real name
      fs.writeFileSync(file, bytes, { mode: 0o600 });
      // the browser reads the file when the form is sent, so it stays until the application has
      // ended (close() removes the private folder)
      await d.giveFile(sel, file);
    },
    /** hand the file at this path to the file input */
    async giveFile(sel, file) {
      await ev("1");
      const r = await send("Runtime.evaluate", { expression: `__im.first(${JSON.stringify(sel)})`, contextId: await world() });
      if (!r.result || !r.result.objectId) throw new Error("not found");
      await send("DOM.setFileInputFiles", { objectId: r.result.objectId, files: [file] });
    },
    /** drop a document on a box that takes nothing else */
    async dropFile(sel, name, b64) {
      const type = /\.docx$/i.test(name) ? "application/vnd.openxmlformats-officedocument.wordprocessingml.document" : "application/pdf";
      if (!(await call("drop", sel, name, type, b64))) throw new Error("not found");
    },
    close() { try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* ignore */ } },
  };
  return d;
}

module.exports = { makeDriver };
