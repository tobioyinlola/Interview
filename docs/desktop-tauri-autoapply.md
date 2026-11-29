# Auto-Apply in the Tauri desktop app

The Tauri app runs Auto-Apply on the person's own computer the same way the Electron app does: a
visible workspace window with the employer's page on the left and the control panel on the right.
**Windows only for now.** macOS's web view (WKWebView) has no browser debugging protocol, so on a Mac
the interface sees no workspace and applications run on our servers ("our servers only").

## How it fits together

```
main window (the InterviewMeet interface)
   │  openWorkspace({token, base})            bridge.js → aa_open_workspace
   ▼
workspace window  ── panel webview  "workspace"   our own page (desktop-tauri/workspace/)
                  │     • holds the token, talks to the API (apiClient.js)
                  │     • runs the shared engine: executor.js → engine.js → driver.js
                  │     • invokes Rust: aa_cdp, aa_employer_open/close, aa_temp_file/clear, aa_ws_attention
                  └─ child webview "employer"     untrusted: no commands, no permissions, no pop-ups,
                                                   navigation only to public https (guard.rs)
```

* **The engine is not rewritten.** `workspace/auto/*.js` are byte-identical copies of the engine the
  Electron app and the tests use (`test/parity.test.js` keeps them identical, and the form scripts
  identical to the server's). `build.mjs` bundles them for the panel page with small shims in
  `workspace/src/shims/` for the Node modules they use (a synchronous SHA-256, random ids, a few
  address checks). The only changed behaviour is `driver.web.js`: documents for uploads are written
  to a private temporary folder by Rust (`aa_temp_file`) and handed to the browser by path.
* **No debugging port is opened.** The panel sends protocol commands to the employer's page through
  `aa_cdp`, which calls WebView2's in-process `CallDevToolsProtocolMethod`.
* **The employer's page cannot reach the app.** Only the webview labelled `workspace` may call the
  commands (checked in Rust, and the capability in `capabilities/workspace.json` names only that
  webview). The page lives in an in-memory (InPrivate) profile in a throw-away folder; cookies and
  cache are cleared after every application and the view is closed.
* **The workspace window is hidden from screen capture** like every other window of this app
  (AGENTS.md).
* The token is kept in Rust memory and handed to the panel once (`aa_ws_config`); it is never written
  to disk and never given to the employer's page.

## Differences from the Electron workspace

| Electron | Tauri |
| --- | --- |
| every sub-request of the employer's page is checked against the public-address rules | navigations are checked (`guard.rs`, including what the name resolves to); sub-requests are not filtered |
| employer session wiped with `clearStorageData` | cookies and cache cleared by protocol command, view closed, profile folder deleted when the window closes |
| macOS supported | Windows only (macOS runs on our servers) |

## Tests

* `cargo test --lib` in `src-tauri/`: the URL and address rules (`guard.rs`), the document-name and
  API-address checks (`autoapply.rs`).
* `npm test` in `desktop-tauri/`: the engine copies are identical; the page shims behave like Node's;
  the built page has no Node left in it; and **the built page, in a real Chromium**, fills a fixture
  employer's form, attaches the CV, submits and gets the employer's own confirmation, hands a hostile
  page back, and leaves nothing behind (with a stand-in for the Rust commands).
* Not covered by automated tests: the Rust window code on a real Windows machine (WebView2 child
  view, InPrivate profile, protocol calls). Try Auto-Apply from the CI installer once before release.

## Building

`npm run build:workspace` writes the panel page into `dist/workspace/`. CI runs it after the
interface build; for local runs, build the interface into `dist/` first (see the workflow).
