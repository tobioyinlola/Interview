"use strict";
// The workspace engine is shared with the Electron app (desktop/) while both exist, and with the
// server (scan_form.js, validate_form.js). Copies must stay byte-identical so a fix in one place
// cannot silently miss another.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const electron = path.join(root, "..", "desktop", "src");
const same = (a, b) => assert.equal(fs.readFileSync(a, "utf8"), fs.readFileSync(b, "utf8"), `${path.relative(root, a)} differs from ${path.relative(root, b)}`);
const hasElectron = fs.existsSync(path.join(electron, "auto"));

test("the shared engine files are identical to the Electron app's", { skip: !hasElectron && "the Electron app is gone: these are now the only copy" }, () => {
  for (const f of ["engine", "rules", "hands", "driver", "executor", "guard", "page_lib", "scan_form", "validate_form", "verify_form", "choices", "settle_form", "next_button", "submit_button", "banner", "judge", "page_state", "apiClient"])
    same(path.join(root, "workspace", "auto", `${f}.js`), path.join(electron, "auto", `${f}.js`));
  same(path.join(root, "workspace", "panel", "workspace-panel.js"), path.join(electron, "workspace-panel.js"));
});

test("the panel page is the Electron one apart from its security policy and script", { skip: !hasElectron && "the Electron app is gone" }, () => {
  const strip = (s) => s.replace(/<meta http-equiv="Content-Security-Policy"[^>]*>/, "").replace(/<script src="[^"]+"><\/script>/, "");
  assert.equal(strip(fs.readFileSync(path.join(root, "workspace", "index.html"), "utf8")), strip(fs.readFileSync(path.join(electron, "workspace.html"), "utf8")));
});

test("the form scripts are identical to the server's", () => {
  const backend = path.join(root, "..", "backend", "app", "autoapply");
  for (const f of ["scan_form", "validate_form", "verify_form", "choices", "settle_form", "next_button", "submit_button", "banner", "judge", "page_state"]) same(path.join(root, "workspace", "auto", `${f}.js`), path.join(backend, `${f}.js`));
});
