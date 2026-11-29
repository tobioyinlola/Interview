# Moving the desktop app from Electron to Tauri

Two desktop apps exist side by side while this happens:

| | Electron (`desktop/`) | Tauri (`desktop-tauri/`) |
| --- | --- | --- |
| Releases | `desktop-v0.3.N` + rolling `desktop-latest` (the website's download buttons) | `tauri-v0.1.N` + rolling `tauri-latest` (the update feed) |
| Installed apps update from | the repo's **latest release** (`latest.yml`) | `tauri-latest/latest.json` |
| Platforms | Windows, Mac | Windows (Auto-Apply on this computer is Windows only; Mac runs it on our servers) |
| Auto-Apply on the person's computer | yes | yes (Windows), see `desktop-tauri-autoapply.md` |
| Stealth HUD, system audio | older approach (re-enforced capture exclusion) | native capture exclusion, WASAPI loopback |

## What is already in place (safe to leave as it is)

* Every Staging merge builds both apps. The Electron one publishes as before; the Tauri one now also
  publishes a **pre-release** (`tauri-v0.1.N`) and refreshes `tauri-latest`.
* Tauri releases are pre-releases on purpose: installed Electron apps update from GitHub's *latest*
  (non-pre-release) release, so a Tauri release must never become it.
* Nobody is moved automatically. Someone who installs the Tauri build from the Releases page gets
  Tauri updates from then on; Electron users keep getting Electron updates.

## Cutover checklist (do these in order, only when the previous one is done)

1. **Try the Tauri build on a real Windows machine.** Download `tauri-v0.1.N` (Releases, pre-release)
   or the artifact on the workflow run. Check: sign in; CV picker; an interview with the stealth HUD
   (hidden in a screen share); system audio; and **Auto-Apply → "Watch it work"** with one real
   application (the workspace window opens, the employer's page fills, the panel shows progress,
   Pause/Skip/Stop and "Try failed ones again" work). The Rust side of the workspace (the WebView2
   child view and in-process protocol calls) has only been type-checked on the Windows target and
   tested through a stand-in, not run on Windows.
2. **Try the Tauri build on a Mac** if Mac users matter: interviews, stealth, CV picker. Auto-Apply
   runs on our servers there.
3. **Invite Windows desktop users to move.** In the back office: Marketing → Segments → "Uses:
   Windows app", then In-app notifications → new → audience that segment, a button linking to the
   newest `tauri-v…` installer. They install it next to the old app and use it; nothing breaks if
   they do not.
4. **Switch the download buttons** on the website to the Tauri installer (point them at a fixed
   release the way `desktop-latest` does) once most people have moved.
5. **Retire Electron**: stop `desktop.yml` publishing (disable the workflow), remove `desktop/`,
   and drop the Electron copies from the parity tests (they skip themselves when `desktop/` is gone;
   the engine copies in `desktop-tauri/workspace/auto/` are then the only ones).

Steps 4 and 5 remove the old app for good. They are deliberately not automated: do them after step 1
has been done by a person on Windows.

## If the Tauri build misbehaves

Nothing to roll back: Electron releases are untouched. Delete or hide the bad `tauri-v…` release and
fix forward; the installed Tauri apps follow `tauri-latest`, which the next good release replaces.
