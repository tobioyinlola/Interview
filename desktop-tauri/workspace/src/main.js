// The Auto-Apply workspace panel (the page in the right-hand column of the workspace window).
// Starts the shared executor (the same code the Electron app runs), then the panel's own view.
import { createApi } from "../auto/apiClient.js";
import * as executorLib from "../auto/executor.js";
import { createWorkspace } from "./workspace.js";

const invoke = (cmd, args) => window.__TAURI__.core.invoke(cmd, args);
const log = (...a) => console.log("[workspace]", ...a);

async function start() {
  const cfg = await invoke("aa_ws_config");
  if (!cfg) {
    document.getElementById("idleText").textContent = "Open Auto-Apply from the InterviewMeet app to start.";
    return;
  }
  const api = createApi({ base: cfg.base, token: cfg.token });
  const { workspace, bridge } = createWorkspace({ invoke, api, log });
  window.workspace = bridge; // what the panel's script talks to (it was written for a preload bridge)
  const exec = executorLib.create({
    api, workspace, version: cfg.version, platform: cfg.platform, name: cfg.name || "This computer", log,
    // the app never sets this; only the automated tests, which serve employer pages over http
    guardOpts: { allowHttpHosts: cfg.allowHttpHosts || [] },
  });
  window.addEventListener("beforeunload", () => exec.stop());
  exec.start();
  await import("../panel/workspace-panel.js");
}

start().catch((e) => {
  log("could not start", e && e.message);
  const t = document.getElementById("idleText");
  if (t) t.textContent = "The workspace could not start. Close this window and open it again.";
});
