//! The Auto-Apply workspace: a window with the employer's page on the left, where the person
//! watches the form fill, and the control panel on the right. Port of `desktop/src/workspace.js`.
//!
//! What runs where:
//!  * The panel (`workspace/` in the interface bundle) is our own page. It holds the sign-in token,
//!    talks to the RoleQuiver API, and runs the same engine as the Electron app (the shared
//!    JavaScript: reading the form, filling it, checking it, asking the server before submit).
//!  * The employer's page is untrusted. It lives in its own child webview with no access to the
//!    app's commands (only the panel's webview may call them), no permissions, no pop-ups, and it
//!    may only navigate to public https addresses (see `guard.rs`).
//!  * The panel drives the employer's page through the browser's own debugging protocol. WebView2
//!    exposes it in-process (`CallDevToolsProtocolMethod`), so no debugging port is ever opened.
//!
//! Windows only for now: macOS's web view has no such protocol, so Auto-Apply there runs on our
//! servers (the app does not offer the workspace on macOS; see bridge.js).

use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;

use base64::{engine::general_purpose::STANDARD, Engine as _};
use serde::Serialize;
use tauri::webview::{NewWindowResponse, WebviewBuilder};
use tauri::{
    command, AppHandle, LogicalPosition, LogicalSize, Manager, Runtime, State, Webview, WebviewUrl,
    WebviewWindowBuilder, WindowEvent,
};
use url::Url;

use crate::guard;

const WS: &str = "workspace";
const EMPLOYER: &str = "employer";
const PANEL_W: f64 = 360.0;

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WsConfig {
    token: String,
    base: String,
    name: String,
    platform: String,
    version: String,
}

#[derive(Default)]
pub struct WorkspaceState {
    config: Mutex<Option<WsConfig>>,
    docs: Mutex<Option<PathBuf>>,
    profile: Mutex<Option<PathBuf>>,
}

fn lock<T>(m: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|e| e.into_inner())
}

static COUNTER: AtomicU64 = AtomicU64::new(0);

/// A short name that is different every time, for private folders.
fn unique() -> String {
    let nanos = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let n = COUNTER.fetch_add(1, Ordering::SeqCst);
    format!("{:x}{:x}{:x}", nanos, std::process::id(), n)
}

pub fn valid_base(base: &str) -> bool {
    match Url::parse(base) {
        Ok(u) => {
            u.scheme() == "https"
                || (u.scheme() == "http" && matches!(u.host_str(), Some("localhost" | "127.0.0.1")))
        }
        Err(_) => false,
    }
}

/// Only the workspace panel may use these commands. The employer's page has a different webview
/// label and is refused (it also has no capability, see capabilities/workspace.json).
fn only_panel<R: Runtime>(webview: &Webview<R>) -> Result<(), String> {
    if webview.label() == WS {
        Ok(())
    } else {
        Err("Not allowed.".into())
    }
}

/// Where the panel page may navigate: its own bundle, nothing else.
fn panel_may_open(url: &Url) -> bool {
    matches!(url.scheme(), "tauri" | "about")
        || matches!(
            url.host_str(),
            Some("tauri.localhost" | "localhost" | "127.0.0.1")
        )
}

fn device_name() -> String {
    let n = std::env::var("COMPUTERNAME")
        .or_else(|_| std::env::var("HOSTNAME"))
        .unwrap_or_default();
    let n: String = n.chars().take(60).collect();
    if n.trim().is_empty() {
        "This computer".into()
    } else {
        n
    }
}

fn platform_name() -> &'static str {
    if cfg!(windows) {
        "windows"
    } else if cfg!(target_os = "macos") {
        "mac"
    } else {
        "linux"
    }
}

/// Put the employer's view on the left, the panel's width on the right.
fn layout<R: Runtime>(app: &AppHandle<R>) {
    let (Some(win), Some(emp)) = (app.get_window(WS), app.get_webview(EMPLOYER)) else {
        return;
    };
    let (Ok(size), Ok(scale)) = (win.inner_size(), win.scale_factor()) else {
        return;
    };
    let w = size.width as f64 / scale;
    let h = size.height as f64 / scale;
    let _ = emp.set_position(LogicalPosition::new(0.0, 0.0));
    let _ = emp.set_size(LogicalSize::new((w - PANEL_W).max(200.0), h));
}

fn cleanup<R: Runtime>(app: &AppHandle<R>) {
    if let Some(emp) = app.get_webview(EMPLOYER) {
        let _ = emp.close();
    }
    let state = app.state::<WorkspaceState>();
    *lock(&state.config) = None;
    let docs = lock(&state.docs).take();
    if let Some(dir) = docs {
        let _ = std::fs::remove_dir_all(dir);
    }
    let profile = lock(&state.profile).take();
    if let Some(dir) = profile {
        let _ = std::fs::remove_dir_all(dir);
    }
}

/// Open the workspace for the signed-in person. Called from the main window only; the token and
/// API address come from the app's own page and are kept in memory (never written anywhere).
#[command]
pub async fn aa_open_workspace<R: Runtime>(
    app: AppHandle<R>,
    webview: Webview<R>,
    state: State<'_, WorkspaceState>,
    token: String,
    base: String,
) -> Result<bool, String> {
    if webview.label() != "main" || token.is_empty() || !valid_base(&base) {
        return Ok(false);
    }
    if let Some(w) = app.get_webview_window(WS) {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
        return Ok(true);
    }
    *lock(&state.config) = Some(WsConfig {
        token,
        base,
        name: device_name(),
        platform: platform_name().into(),
        version: app.package_info().version.to_string(),
    });
    // a private, throw-away profile folder: the employer's cookies never reach the app's own
    let profile = std::env::temp_dir().join(format!("im-ws-{}", unique()));
    *lock(&state.profile) = Some(profile.clone());

    let window = WebviewWindowBuilder::new(&app, WS, WebviewUrl::App("workspace/index.html".into()))
        .title("RoleQuiver Auto-Apply")
        .inner_size(1320.0, 860.0)
        .min_inner_size(900.0, 600.0)
        .visible(false)
        .incognito(true)
        .data_directory(profile)
        .on_navigation(panel_may_open)
        .build()
        .map_err(|e| e.to_string())?;

    // the app must be hidden from screen sharing at all times, this window too (AGENTS.md)
    crate::stealth::apply_native_stealth(&window, false);
    let _ = window.show();
    crate::stealth::re_enforce_stealth(&window);

    let handle = app.clone();
    let win = window.clone();
    window.on_window_event(move |event| match event {
        WindowEvent::Resized(_) | WindowEvent::ScaleFactorChanged { .. } => layout(&handle),
        WindowEvent::Focused(_) => crate::stealth::re_enforce_stealth(&win),
        WindowEvent::Destroyed => cleanup(&handle),
        _ => {}
    });
    log::info!("[Auto-Apply] workspace opened");
    Ok(true)
}

/// What the panel needs to start: the token, the API address and who this computer is.
#[command]
pub async fn aa_ws_config<R: Runtime>(
    webview: Webview<R>,
    state: State<'_, WorkspaceState>,
) -> Result<Option<WsConfig>, String> {
    only_panel(&webview)?;
    Ok(lock(&state.config).clone())
}

/// Bring the workspace to the front (a check is waiting for the person).
#[command]
pub async fn aa_ws_attention<R: Runtime>(
    app: AppHandle<R>,
    webview: Webview<R>,
) -> Result<(), String> {
    only_panel(&webview)?;
    if let Some(w) = app.get_webview_window(WS) {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
        // the taskbar button flashes when Windows does not let the window come forward
        let _ = w.request_user_attention(Some(tauri::UserAttentionType::Critical));
    }
    Ok(())
}

/// A fresh, empty employer view (the previous one, with everything it stored, is gone).
#[command]
pub async fn aa_employer_open<R: Runtime>(
    app: AppHandle<R>,
    webview: Webview<R>,
    state: State<'_, WorkspaceState>,
) -> Result<(), String> {
    only_panel(&webview)?;
    if let Some(old) = app.get_webview(EMPLOYER) {
        let _ = old.close();
    }
    let window = app.get_window(WS).ok_or("The workspace is not open.")?;
    let mut builder = WebviewBuilder::new(
        EMPLOYER,
        WebviewUrl::External(Url::parse("about:blank").map_err(|e| e.to_string())?),
    )
    .incognito(true)
    // never anything but a public https page; pop-ups are refused
    .on_navigation(|url| url.as_str() == "about:blank" || guard::allowed(url))
    .on_new_window(|_url, _features| NewWindowResponse::Deny);
    if let Some(dir) = lock(&state.profile).clone() {
        builder = builder.data_directory(dir);
    }
    let size = window.inner_size().map_err(|e| e.to_string())?;
    let scale = window.scale_factor().map_err(|e| e.to_string())?;
    let (w, h) = (size.width as f64 / scale, size.height as f64 / scale);
    let view = window
        .add_child(
            builder,
            LogicalPosition::new(0.0, 0.0),
            LogicalSize::new((w - PANEL_W).max(200.0), h),
        )
        .map_err(|e| e.to_string())?;
    deny_permissions(&view);
    *lock(&NET) = None; // whatever the page before this one sent is not this page's
    watch_network(&view);
    Ok(())
}

/// Close the employer's view.
#[command]
pub async fn aa_employer_close<R: Runtime>(
    app: AppHandle<R>,
    webview: Webview<R>,
) -> Result<(), String> {
    only_panel(&webview)?;
    if let Some(v) = app.get_webview(EMPLOYER) {
        let _ = v.close();
    }
    *lock(&NET) = None;
    Ok(())
}

/// What the employer's page has sent since this was last asked, so the panel can tell whether a
/// press went out. In memory only. `None`: nobody is watching, which is not the same as nothing sent.
static NET: Mutex<Option<NetLog>> = Mutex::new(None);
const NET_MAX: usize = 5000;

#[derive(Default)]
struct NetLog {
    events: Vec<String>, // each one the JSON text {"method": …, "params": …}
    lost: bool,          // more came than was kept
}

impl NetLog {
    #[cfg_attr(not(windows), allow(dead_code))]
    fn add(&mut self, method: &str, params: &str) {
        if self.events.len() >= NET_MAX {
            self.lost = true;
        } else {
            self.events
                .push(format!(r#"{{"method":"{method}","params":{params}}}"#));
        }
    }
}

/// Everything noted so far, which is then forgotten. An error when some of it may be missing: the
/// panel must then say it does not know, never that nothing was sent.
fn net_drain(log: &mut Option<NetLog>) -> Result<String, String> {
    let all = std::mem::take(log.as_mut().ok_or("Nobody is watching the page.")?);
    if all.lost {
        return Err("The page sent more than was noted.".into());
    }
    Ok(format!("[{}]", all.events.join(",")))
}

/// The browser events about what the page sent, as a JSON list.
#[command]
pub async fn aa_net_events<R: Runtime>(webview: Webview<R>) -> Result<String, String> {
    only_panel(&webview)?;
    net_drain(&mut lock(&NET))
}

/// Note the requests the employer's page makes (they come once the panel has sent Network.enable).
#[cfg(windows)]
fn watch_network<R: Runtime>(view: &Webview<R>) {
    use webview2_com::{take_pwstr, DevToolsProtocolEventReceivedEventHandler};
    use windows62::core::{HSTRING, PWSTR};

    let _ = view.with_webview(|platform| unsafe {
        let watching = (|| -> windows62::core::Result<()> {
            let core = platform.controller().CoreWebView2()?;
            for method in [
                "Network.requestWillBeSent",
                "Network.responseReceived",
                "Network.loadingFailed",
            ] {
                let events = core.GetDevToolsProtocolEventReceiver(&HSTRING::from(method))?;
                let handler =
                    DevToolsProtocolEventReceivedEventHandler::create(Box::new(move |_, args| {
                        if let Some(args) = args {
                            let mut json = PWSTR::null();
                            args.ParameterObjectAsJson(&mut json)?;
                            let json = take_pwstr(json);
                            if let Some(log) = lock(&NET).as_mut() {
                                log.add(method, &json);
                            }
                        }
                        Ok(())
                    }));
                let mut token = Default::default();
                events.add_DevToolsProtocolEventReceived(&handler, &mut token)?;
            }
            Ok(())
        })();
        if watching.is_ok() {
            *lock(&NET) = Some(NetLog::default());
        }
    });
}

#[cfg(not(windows))]
fn watch_network<R: Runtime>(_view: &Webview<R>) {}

/// Run one browser debugging-protocol command on the employer's page; the answer is the JSON text.
#[command]
pub async fn aa_cdp<R: Runtime>(
    app: AppHandle<R>,
    webview: Webview<R>,
    method: String,
    params: String,
) -> Result<String, String> {
    only_panel(&webview)?;
    let view = app
        .get_webview(EMPLOYER)
        .ok_or("The employer's page is not open.")?;
    cdp(view, method, params).await
}

#[cfg(windows)]
async fn cdp<R: Runtime>(view: Webview<R>, method: String, params: String) -> Result<String, String> {
    use webview2_com::CallDevToolsProtocolMethodCompletedHandler;
    use windows62::core::HSTRING;

    let (tx, rx) = std::sync::mpsc::channel::<Result<String, String>>();
    let tx_err = tx.clone();
    view.with_webview(move |platform| unsafe {
        let started = (|| -> Result<(), String> {
            let core = platform
                .controller()
                .CoreWebView2()
                .map_err(|e| e.to_string())?;
            let handler = CallDevToolsProtocolMethodCompletedHandler::create(Box::new(
                move |result, json| {
                    let _ = tx.send(match result {
                        Ok(()) => Ok(json),
                        Err(e) => Err(e.to_string()),
                    });
                    Ok(())
                },
            ));
            core.CallDevToolsProtocolMethod(&HSTRING::from(method), &HSTRING::from(params), &handler)
                .map_err(|e| e.to_string())
        })();
        if let Err(e) = started {
            let _ = tx_err.send(Err(e));
        }
    })
    .map_err(|e| e.to_string())?;
    tauri::async_runtime::spawn_blocking(move || {
        rx.recv_timeout(std::time::Duration::from_secs(60))
            .map_err(|_| "The page did not answer in time.".to_string())?
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(not(windows))]
async fn cdp<R: Runtime>(_view: Webview<R>, _method: String, _params: String) -> Result<String, String> {
    Err("Auto-Apply on this computer is available on Windows for now.".into())
}

/// The employer's page may not ask for the camera, microphone, location, notifications, ….
#[cfg(windows)]
fn deny_permissions<R: Runtime>(view: &Webview<R>) {
    use webview2_com::Microsoft::Web::WebView2::Win32::COREWEBVIEW2_PERMISSION_STATE_DENY;
    use webview2_com::PermissionRequestedEventHandler;

    let _ = view.with_webview(|platform| unsafe {
        if let Ok(core) = platform.controller().CoreWebView2() {
            let handler = PermissionRequestedEventHandler::create(Box::new(|_, args| {
                if let Some(args) = args {
                    args.SetState(COREWEBVIEW2_PERMISSION_STATE_DENY)?;
                }
                Ok(())
            }));
            let mut token = Default::default();
            let _ = core.add_PermissionRequested(&handler, &mut token);
        }
    });
}

#[cfg(not(windows))]
fn deny_permissions<R: Runtime>(_view: &Webview<R>) {}

fn safe_name(name: &str) -> String {
    let cleaned: String = name
        .chars()
        .map(|c| if c.is_alphanumeric() || matches!(c, '.' | ' ' | '-' | '_') { c } else { '_' })
        .take(120)
        .collect();
    let cleaned = cleaned.trim_matches(|c| c == '.' || c == ' ').to_string();
    if cleaned.is_empty() {
        "document".into()
    } else {
        cleaned
    }
}

/// A document to attach, written to a private temporary folder (the browser needs a real file).
/// The employer sees the real file name. Returns the path.
#[command]
pub async fn aa_temp_file<R: Runtime>(
    webview: Webview<R>,
    state: State<'_, WorkspaceState>,
    name: String,
    data: String,
) -> Result<String, String> {
    only_panel(&webview)?;
    let bytes = STANDARD.decode(data.as_bytes()).map_err(|e| e.to_string())?;
    if bytes.len() > 10 * 1024 * 1024 {
        return Err("That document is too large.".into());
    }
    let root = {
        let mut docs = lock(&state.docs);
        docs.get_or_insert_with(|| std::env::temp_dir().join(format!("im-docs-{}", unique())))
            .clone()
    };
    let dir = root.join(unique());
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let file = dir.join(safe_name(&name));
    std::fs::write(&file, bytes).map_err(|e| e.to_string())?;
    Ok(file.to_string_lossy().into_owned())
}

/// Delete every document written for the application that just ended.
#[command]
pub async fn aa_temp_clear<R: Runtime>(
    webview: Webview<R>,
    state: State<'_, WorkspaceState>,
) -> Result<(), String> {
    only_panel(&webview)?;
    let docs = lock(&state.docs).take();
    if let Some(dir) = docs {
        let _ = std::fs::remove_dir_all(dir);
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_api_address_must_be_https_or_local() {
        assert!(valid_base("https://app.interviewmeet.com"));
        assert!(valid_base("http://localhost:8000"));
        assert!(valid_base("http://127.0.0.1:8000"));
        assert!(!valid_base("http://example.com"));
        assert!(!valid_base("ftp://example.com"));
        assert!(!valid_base("not a url"));
        assert!(!valid_base(""));
    }

    #[test]
    fn the_panel_may_only_stay_in_its_own_bundle() {
        for ok in ["https://tauri.localhost/workspace/index.html", "tauri://localhost/x", "http://localhost:5173/"] {
            assert!(panel_may_open(&Url::parse(ok).unwrap()), "{ok}");
        }
        for bad in ["https://evil.example/", "https://jobs.lever.co/x", "file:///c:/x"] {
            assert!(!panel_may_open(&Url::parse(bad).unwrap()), "{bad}");
        }
    }

    #[test]
    fn what_the_page_sent_is_told_once_and_a_gap_is_never_silence() {
        assert!(net_drain(&mut None).is_err());
        let mut log = Some(NetLog::default());
        assert_eq!(net_drain(&mut log).unwrap(), "[]");
        log.as_mut().unwrap().add("Network.loadingFailed", r#"{"requestId":"1"}"#);
        log.as_mut().unwrap().add("Network.loadingFailed", r#"{"requestId":"2"}"#);
        let told: serde_json::Value = serde_json::from_str(&net_drain(&mut log).unwrap()).unwrap();
        assert_eq!(told[1]["params"]["requestId"], "2");
        assert_eq!(net_drain(&mut log).unwrap(), "[]");
        for _ in 0..=NET_MAX {
            log.as_mut().unwrap().add("Network.loadingFailed", "{}");
        }
        assert!(net_drain(&mut log).is_err());
        assert_eq!(net_drain(&mut log).unwrap(), "[]");
    }

    #[test]
    fn document_names_cannot_climb_out_of_their_folder() {
        assert_eq!(safe_name("CV - Ada Obi.pdf"), "CV - Ada Obi.pdf");
        assert!(!safe_name("../../etc/passwd").contains(['/', '\\']));
        assert!(!safe_name("../../etc/passwd").starts_with('.'));
        assert!(!safe_name("a/b\\c:d").contains(['/', '\\', ':']));
        assert_eq!(safe_name("   "), "document");
        assert_eq!(safe_name(""), "document");
        assert!(safe_name(&"x".repeat(500)).len() <= 120);
    }
}
