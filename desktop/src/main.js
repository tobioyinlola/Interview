"use strict";
const fs = require("node:fs");
const path = require("node:path");
const {
  app,
  BrowserWindow,
  Menu,
  desktopCapturer,
  dialog,
  globalShortcut,
  ipcMain,
  protocol,
  session,
  shell,
} = require("electron");
const { load } = require("./config");
const protocolRules = require("./protocol");
const workspaceLib = require("./workspace");
const {
  SCHEME,
  navigationDecision,
  permissionAllowed,
  windowOpenDecision,
  FLOAT_FRAME,
  captureAllowed,
  parseAuthLink,
  isGoogleStartUrl,
  linkFromArgv,
} = require("./policy");
const { applyNativeStealth, reEnforceStealth } = require("./stealth");

const { siteOrigin, appUrl, appOrigin, packed } = load();

// Log GPU process crashes so we can diagnose white-screen issues.
app.on("child-process-gone", (_event, details) => {
  if (details.type === "GPU") {
    console.error("[main] GPU process gone:", details.reason, details.exitCode);
  }
});

// the interface is served from inside the app, so it opens with no internet
if (packed) protocolRules.registerScheme(protocol);
let win = null;

// --- Stealth Mode State ---
let isStealthActive = false;
let isClickThrough = false;
let stealthTransitioning = false; // guards against re-entrant enter/exit calls
// Save normal-window geometry so we can restore it cleanly after a session
let normalBounds = null;

// interviewmeet:// is how the browser hands the app back after Google sign-in. In development the
// app is run as `electron .`, which needs its path passed along to be registered.
if (process.defaultApp && process.argv.length >= 2) {
  app.setAsDefaultProtocolClient(SCHEME, process.execPath, [path.resolve(process.argv[1])]);
} else {
  app.setAsDefaultProtocolClient(SCHEME);
}

let pendingLink = linkFromArgv(process.argv); // the app was started by the link (Windows, Linux)

/** The browser finished Google sign-in: carry on inside the app's window. */
function handleDeepLink(url) {
  const query = parseAuthLink(url);
  if (!query) return;
  if (!win) {
    pendingLink = url; // the window is not up yet; use the link once it is
    return;
  }
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
  win.loadURL(`${appOrigin}/auth/app?${query}`);
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", (_event, argv) => {
    const link = linkFromArgv(argv);
    if (link) handleDeepLink(link);
    else if (win) {
      if (win.isMinimized()) win.restore();
      win.focus();
    }
  });
  app.on("open-url", (event, url) => {
    event.preventDefault(); // macOS delivers the link here
    handleDeepLink(url);
  });
}

// Private screens (settings, CV, mailbox passwords, the back office) ask for capture protection. In
// this build the window is ALWAYS excluded from screen capture (AGENTS.md: "hidden from screen
// sharing, proctoring or monitoring tools at all times"), so these only re-assert it and report
// that it is on. The live-session flag changes nothing: it never switches protection off.
ipcMain.handle("im:privacy", () => {
  if (win && !win.isDestroyed()) reEnforceStealth(win);
  return { active: true };
});
ipcMain.handle("im:privacy-live", () => {});

ipcMain.on("im:open-in-browser", (event, url) => {
  // only the app's own pages may ask, and only for its own Google sign-in address
  const from = event.senderFrame ? event.senderFrame.url : "";
  if (captureAllowed(from, appOrigin) && isGoogleStartUrl(url, siteOrigin)) {
    shell.openExternal(url);
  }
});

// The CV picker. The ordinary file input opens wherever the system last left off, which for a
// packaged Windows app is the app's own data folder; this one starts in Downloads.
const CV_MAX_BYTES = 5 * 1024 * 1024;
ipcMain.handle("im:pick-cv", async (event) => {
  const from = event.senderFrame ? event.senderFrame.url : "";
  if (!captureAllowed(from, appOrigin)) return null;
  const win = BrowserWindow.fromWebContents(event.sender) || undefined;
  const picked = await dialog.showOpenDialog(win, {
    title: "Choose your CV",
    defaultPath: app.getPath("downloads"),
    properties: ["openFile"],
    filters: [
      { name: "CV (PDF, Word or text)", extensions: ["pdf", "docx", "txt"] },
      { name: "All files", extensions: ["*"] },
    ],
  });
  if (picked.canceled || !picked.filePaths[0]) return null;
  const file = picked.filePaths[0];
  const { size } = await fs.promises.stat(file);
  const name = path.basename(file);
  if (size > CV_MAX_BYTES) return { name, tooBig: true };
  return { name, data: new Uint8Array(await fs.promises.readFile(file)) };
});

// The Auto-Apply workspace: the app's own page hands over the sign-in token and API address (only
// the app's own pages may), and the workspace then carries applications out in a visible window.
// (Only an unpackaged build, run by the tests, may be told to reach a plain-http fixture site.)
const testHosts = !app.isPackaged && process.env.IM_TEST_HTTP_HOSTS ? process.env.IM_TEST_HTTP_HOSTS.split(",") : [];
const workspace = workspaceLib.create({
  electron: require("electron"),
  appVersion: app.getVersion(),
  guardOpts: { allowHttpHosts: testHosts },
  log: (...a) => { if (!app.isPackaged) console.error("[workspace]", ...a); },
});
ipcMain.handle("im:open-workspace", (event, opts) => {
  const from = event.senderFrame ? event.senderFrame.url : "";
  if (!captureAllowed(from, appOrigin) || !opts || typeof opts !== "object") return false;
  return workspace.open({
    token: typeof opts.token === "string" ? opts.token : "",
    base: typeof opts.base === "string" ? opts.base : "",
    name: require("node:os").hostname().slice(0, 60),
    platform: process.platform === "win32" ? "windows" : process.platform === "darwin" ? "mac" : "linux",
  });
});
ipcMain.handle("im:workspace-open", () => workspace.isOpen());

function openExternal(url) {
  if (navigationDecision(url, appOrigin) !== "deny") shell.openExternal(url);
}

function secure(ses) {
  ses.setPermissionRequestHandler((wc, permission, cb, details) =>
    cb(permissionAllowed(permission, details.requestingUrl || wc.getURL(), appOrigin)),
  );
  ses.setPermissionCheckHandler((_wc, permission, requestingOrigin) =>
    permissionAllowed(permission, requestingOrigin, appOrigin),
  );
  // The web app asks to "share a tab". Here there is no tab picker: the whole computer's sound
  // output is shared (the interviewer's voice, from Meet, Zoom or Teams). Video is required by the
  // API but the app never reads it.
  ses.setDisplayMediaRequestHandler(
    async (request, callback) => {
      const frameUrl = request.frame ? request.frame.url : "";
      if (!captureAllowed(frameUrl, appOrigin)) return callback({});
      try {
        const sources = await desktopCapturer.getSources({ types: ["screen"] });
        if (!sources.length) return callback({});
        callback({ video: sources[0], audio: "loopback" });
      } catch {
        callback({});
      }
    },
    { useSystemPicker: false },
  );
}

function createWindow() {
  win = new BrowserWindow({
    width: 1280,
    height: 860,
    minWidth: 420,
    minHeight: 500,
    // CRITICAL: transparent MUST be false on Windows.  transparent:true sets
    // WS_EX_LAYERED, which causes DWM to silently reject SetWindowDisplayAffinity
    // with error code 8 — the window then shows up in screen captures.
    // The Tauri app works because it uses transparent:false.
    // For semi-transparent HUD appearance, use CSS (rgba / opacity) in the renderer.
    transparent: false,
    backgroundColor: "#0f172a",
    frame: false,
    hasShadow: false,
    thickFrame: false,
    show: false,
    title: "InterviewMeet",
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webSecurity: true,
      spellcheck: true,
      // A live interview keeps listening while the window is behind the call or minimised; the
      // browser's habit of slowing hidden pages would make captions and answers late.
      backgroundThrottling: false,
    },
  });

  // Apply capture exclusion immediately on window creation.
  // stealth.js handles both platforms:
  //   Windows: strips WS_EX_LAYERED, applies WDA_EXCLUDEFROMCAPTURE, logs verification
  //   macOS:   sets content protection (setSharingType:NSWindowSharingNone)
  applyNativeStealth(win, true);

  win.once("ready-to-show", () => {
    win.show();
  });
  // Re-assert capture protection on show/restore:
  //   macOS: WindowServer silently resets NSWindowSharingType
  //   Windows: SetWindowDisplayAffinity can be lost after hide/show (Electron #45868)
  if (process.platform === "darwin") {
    win.on("show", () => win.setContentProtection(true));
    win.on("restore", () => win.setContentProtection(true));
  } else if (process.platform === "win32") {
    win.on("show", () => {
      if (isStealthActive) reEnforceStealth(win);
    });
    win.on("restore", () => {
      if (isStealthActive) reEnforceStealth(win);
    });
  }
  // The title bar always says the app's name, not whatever the current web page is called.
  win.on("page-title-updated", (event) => event.preventDefault());
  win.webContents.setUserAgent(
    `${win.webContents.getUserAgent()} InterviewMeetDesktop/${app.getVersion()}`,
  );
  win.webContents.setWindowOpenHandler(({ url, frameName }) => {
    const d = windowOpenDecision(url, frameName, appOrigin);
    if (d === "allow") return { action: "allow" };
    if (d === "float") {
      // The answer panel's own window: small, on top of the call, easy to move and resize. Nothing
      // here hides it from screen capture.
      return {
        action: "allow",
        overrideBrowserWindowOptions: {
          width: 420,
          height: 560,
          minWidth: 300,
          minHeight: 220,
          alwaysOnTop: true,
          autoHideMenuBar: true,
          minimizable: true,
          title: "InterviewMeet: question and answer",
          backgroundColor: "#ffffff",
        },
      };
    }
    openExternal(url);
    return { action: "deny" };
  });
  win.webContents.on("did-create-window", (child, details) => {
    if (details.frameName !== FLOAT_FRAME) return;
    child.setAlwaysOnTop(true, "floating"); // above a full-screen call, not just above windows
    child.setMenuBarVisibility(false);
    child.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    child.webContents.on("will-navigate", (event) => event.preventDefault());
    const closeWithApp = () => {
      if (!child.isDestroyed()) child.close();
    };
    win.once("closed", closeWithApp);
    child.once("closed", () => win && win.removeListener("closed", closeWithApp));
  });
  win.webContents.on("will-navigate", (event, url) => {
    const d = navigationDecision(url, appOrigin);
    if (d === "allow") return;
    event.preventDefault();
    if (d === "external") openExternal(url);
  });
  // --- Renderer crash / failure recovery ---
  // Without these handlers a renderer crash leaves a permanent white screen with no way
  // to recover.  Auto-reload lets the user continue without restarting the whole app.
  win.webContents.on("render-process-gone", (_event, details) => {
    console.error("[main] renderer gone:", details.reason, details.exitCode);
    if (win && !win.isDestroyed()) {
      // "clean-exit" means the page navigated normally — no reload needed.
      if (details.reason !== "clean-exit") {
        setTimeout(() => {
          if (win && !win.isDestroyed()) win.loadURL(appUrl);
        }, 500);
      }
    }
  });
  win.webContents.on("did-fail-load", (_event, code, desc, url, isMainFrame) => {
    if (!isMainFrame) return; // sub-frame failures are harmless
    console.error("[main] did-fail-load:", code, desc, url);
    // ERR_ABORTED (-3) fires on normal navigations — ignore it.
    if (code === -3) return;
    setTimeout(() => {
      if (win && !win.isDestroyed()) win.loadURL(appUrl);
    }, 1000);
  });
  win.webContents.on("unresponsive", () => {
    console.error("[main] renderer unresponsive");
  });
  win.webContents.on("responsive", () => {
    console.log("[main] renderer responsive again");
  });

  win.on("closed", () => {
    win = null;
    win32AffinityApplied = false; // allow re-application on a new window
  });
  win.loadURL(appUrl);
  win.webContents.once("did-finish-load", () => {
    if (pendingLink) {
      const link = pendingLink;
      pendingLink = null;
      handleDeepLink(link);
    }
  });
}

// ---------------------------------------------------------------------------
// Stealth Mode (Single-Window Dynamic Morphing)
//
// When the user enters a live interview session the window hides for ~40 ms,
// morphs into a compact floating HUD that is completely excluded from every
// screen-sharing and proctoring tool, then re-appears without focus-stealing.
// Exiting stealth restores the full-size normal window to its previous bounds.
//
// STRICT REQUIREMENT: screen-capture protection is re-asserted on EVERY entry
// into stealth mode because macOS WindowServer can silently reset NSWindowSharing
// when the Dock icon is hidden.  Content protection is also kept on during
// normal mode (setContentProtection(true) in createWindow) so the app is never
// accidentally exposed.
// ---------------------------------------------------------------------------

function enterStealthMode() {
  if (!win || win.isDestroyed()) return;
  if (isStealthActive || stealthTransitioning) return;
  stealthTransitioning = true;
  isStealthActive = true;
  isClickThrough = false;

  // Save bounds so we can restore them when exiting stealth.
  // If window is currently maximized, unmaximize first so Win32 allows sizing down.
  const wasMaximized = win.isMaximized();
  if (wasMaximized) {
    normalBounds = win.getNormalBounds ? win.getNormalBounds() : win.getBounds();
    win.unmaximize();
  } else {
    normalBounds = win.getBounds();
  }

  // 1. Hide briefly to prevent OS resize / frame-removal flicker.
  win.hide();

  // 2. Apply full native stealth: WDA_EXCLUDEFROMCAPTURE + WS_EX_TOOLWINDOW (Windows),
  //    Dock hide + content protection (macOS).  stealth.js strips WS_EX_LAYERED and
  //    logs verification so we can confirm Windows accepted the affinity.
  applyNativeStealth(win, true);

  // 4. Morph window into compact floating HUD (450x680, matching terminal overlay ergonomics).
  const { screen } = require("electron");
  const primaryDisplay = screen.getPrimaryDisplay();
  const { width: sw } = primaryDisplay.workAreaSize;
  const targetX = Math.max(20, sw - 470);
  const targetY = 30;

  win.setMinimumSize(300, 300);
  win.setBounds({ x: targetX, y: targetY, width: 450, height: 680 });
  win.setResizable(false);
  win.setHasShadow(false);
  win.setAlwaysOnTop(true, "screen-saver", 1);
  // Float above full-screen spaces on macOS (Zoom, Meet, Teams maximised)
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });

  // 5. Show without stealing focus from the interviewer's meeting window.
  win.showInactive();

  // 6. CRITICAL: Re-apply capture exclusion AFTER the window is visible.
  //    SetWindowDisplayAffinity called on a hidden window may not persist
  //    after show (confirmed bug in Electron PRs #45868, #47020).
  //    Also, Electron APIs like setAlwaysOnTop/setBounds/etc. above may have
  //    sneaked WS_EX_LAYERED back.  reEnforceStealth checks and fixes it.
  reEnforceStealth(win);

  // Notify renderer that stealth state changed.
  win.webContents.send("im:stealth-state", { active: true, clickThrough: false });
  stealthTransitioning = false;
}

function exitStealthMode() {
  if (!win || win.isDestroyed()) return;
  if (!isStealthActive || stealthTransitioning) return;
  stealthTransitioning = true;
  isStealthActive = false;

  // Disable click-through before restoring.
  if (isClickThrough) {
    isClickThrough = false;
    win.setIgnoreMouseEvents(false);
    reEnforceStealth(win);
  }

  // 1. Hide while we restore the window so the morphing is invisible.
  win.hide();

  // 2. Remove stealth native flags: restores WS_EX_APPWINDOW, removes WS_EX_TOOLWINDOW,
  //    clears WDA_EXCLUDEFROMCAPTURE, restores Dock on macOS.
  applyNativeStealth(win, false);

  // 3. Restore normal OS chrome.
  win.setAlwaysOnTop(false);
  win.setVisibleOnAllWorkspaces(false);
  win.setResizable(true);
  win.setMinimumSize(420, 500);
  win.setHasShadow(true);

  // 4. Restore previous bounds, or fall back to defaults.
  if (normalBounds) {
    win.setBounds(normalBounds);
    normalBounds = null;
  } else {
    win.setSize(1280, 860);
    win.center();
  }

  // 5. Bring the app to the front normally.
  win.show();
  win.focus();

  // Notify renderer.
  win.webContents.send("im:stealth-state", { active: false, clickThrough: false });
  stealthTransitioning = false;
}

// IPC surface exposed to the renderer (through preload.js)
ipcMain.handle("im:stealth-set-mode", (_event, enable) => {
  if (enable) {
    enterStealthMode();
  } else {
    exitStealthMode();
  }
  return { ok: true, stealth: !!enable };
});
ipcMain.handle("im:stealth-enter", () => enterStealthMode());
ipcMain.handle("im:stealth-exit", () => exitStealthMode());
ipcMain.handle("im:stealth-set-click-through", (_event, enable) => {
  if (!win || win.isDestroyed() || !isStealthActive) return;
  isClickThrough = !!enable;
  // { forward: true } passes pointer events to whatever is beneath the HUD
  // while still letting CSS :hover states fire on the drag-handle area.
  win.setIgnoreMouseEvents(isClickThrough, { forward: true });
  // setIgnoreMouseEvents may sneak WS_EX_LAYERED back — re-strip it and
  // re-apply WDA_EXCLUDEFROMCAPTURE so the HUD stays invisible to capture.
  reEnforceStealth(win);
  win.webContents.send("im:stealth-state", { active: true, clickThrough: isClickThrough });
});
ipcMain.handle("im:stealth-query", () => ({
  active: isStealthActive,
  clickThrough: isClickThrough,
}));

// Frameless window control handlers for desktop normal mode
ipcMain.handle("im:window-control", (_event, action) => {
  if (!win || win.isDestroyed()) return;
  if (action === "minimize") win.minimize();
  else if (action === "maximize") {
    if (win.isMaximized()) win.unmaximize();
    else win.maximize();
  } else if (action === "close") win.close();
});
ipcMain.handle("im:window-minimize", () => {
  if (win && !win.isDestroyed()) win.minimize();
});
ipcMain.handle("im:window-maximize", () => {
  if (win && !win.isDestroyed()) {
    if (win.isMaximized()) win.unmaximize();
    else win.maximize();
  }
});
ipcMain.handle("im:window-close", () => {
  if (win && !win.isDestroyed()) win.close();
});

function buildMenu() {
  const mac = process.platform === "darwin";
  // Windows apps do not show a menu bar: the app looks like a program, not a web page. Copy, paste
  // and the other editing keys still work in text boxes without it. Mac keeps its menu, which the
  // system expects (and which carries Quit, Hide and the edit shortcuts).
  if (!mac) {
    Menu.setApplicationMenu(null);
    return;
  }
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      ...(mac ? [{ role: "appMenu" }] : []),
      { role: "editMenu" },
      {
        label: "View",
        submenu: [
          { role: "reload" },
          { role: "togglefullscreen" },
          { role: "resetZoom" },
          { role: "zoomIn" },
          { role: "zoomOut" },
        ],
      },
      { role: "windowMenu" },
    ]),
  );
}

const UPDATE_EVERY_MS = 4 * 60 * 60 * 1000;

/** New versions arrive by themselves: the app looks for one when it starts and every few hours,
 *  downloads it quietly, and offers a restart when it is ready (otherwise it installs when the app is
 *  next closed). Mac apps that are not yet signed cannot install updates this way: the website shows
 *  an "update available" banner with the download instead. */
function startUpdates() {
  if (!app.isPackaged) return;
  try {
    const { autoUpdater } = require("electron-updater");
    autoUpdater.autoDownload = true;
    autoUpdater.autoInstallOnAppQuit = true;
    autoUpdater.on("error", () => {}); // updates are a convenience; the app works without them
    autoUpdater.on("update-downloaded", (info) => {
      if (!win) return;
      dialog
        .showMessageBox(win, {
          type: "info",
          title: "InterviewMeet",
          message: `Version ${info.version} is ready.`,
          detail: "Restart now to finish updating, or it will update the next time you close the app.",
          buttons: ["Restart now", "Later"],
          defaultId: 0,
          cancelId: 1,
        })
        .then(({ response }) => {
          if (response === 0) autoUpdater.quitAndInstall();
        })
        .catch(() => {});
    });
    const check = () => autoUpdater.checkForUpdates().catch(() => {});
    check();
    setInterval(check, UPDATE_EVERY_MS).unref();
  } catch {
    /* no updater available */
  }
}

app.whenReady().then(() => {
  if (packed) protocolRules.serve(protocol, path.join(__dirname, "..", "app-dist"));
  secure(session.defaultSession);
  buildMenu();
  createWindow();
  startUpdates();

  // Global hotkeys active throughout the app lifetime.
  // These let the user manage the HUD without touching the mouse or switching windows.
  globalShortcut.register("CommandOrControl+Shift+H", () => {
    if (!win || !isStealthActive) return;
    if (win.isVisible()) {
      win.hide();
    } else {
      win.showInactive();
      // Re-assert capture protection when re-showing after a manual hide.
      // macOS: WindowServer can reset sharingType
      // Windows: SetWindowDisplayAffinity can be lost after hide/show
      if (process.platform === "darwin") {
        win.setContentProtection(true);
      } else {
        reEnforceStealth(win);
      }
    }
  });

  globalShortcut.register("CommandOrControl+Shift+M", () => {
    if (!win || !isStealthActive) return;
    isClickThrough = !isClickThrough;
    win.setIgnoreMouseEvents(isClickThrough, { forward: true });
    // setIgnoreMouseEvents may sneak WS_EX_LAYERED back — re-strip it and
    // re-apply WDA_EXCLUDEFROMCAPTURE so the HUD stays invisible to capture.
    reEnforceStealth(win);
    win.webContents.send("im:stealth-state", { active: true, clickThrough: isClickThrough });
  });

  app.on("activate", () => {
    // Only create a new window if there truly are none. When stealth mode hid the Dock icon
    // the window still exists (it is just hidden from the task switcher), so we must check
    // our own `win` reference rather than relying solely on getAllWindows().
    if (!win && BrowserWindow.getAllWindows().length === 0) createWindow();
    else if (win && !win.isDestroyed() && !isStealthActive) {
      // If the app is not in stealth mode, re-show the existing window.
      if (win.isMinimized()) win.restore();
      win.show();
      win.focus();
    }
  });
});

app.on("window-all-closed", () => {
  globalShortcut.unregisterAll();
  if (process.platform !== "darwin") app.quit();
});
