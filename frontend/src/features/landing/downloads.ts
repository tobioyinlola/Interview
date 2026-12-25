/** The installers live on one fixed release ("desktop-latest") that every desktop build refreshes, so
 *  these addresses never depend on which build is newest. The file names are fixed in
 *  desktop/electron-builder.yml. */
const DOWNLOADS =
  "https://github.com/tobioyinlola/Interview/releases/download/desktop-latest";
export const WINDOWS_DOWNLOAD_URL = `${DOWNLOADS}/InterviewMeet-Setup.exe`;

export const MAC_ARM_DOWNLOAD_URL = `${DOWNLOADS}/InterviewMeet-mac-arm64.dmg`;
export const MAC_INTEL_DOWNLOAD_URL = `${DOWNLOADS}/InterviewMeet-mac-x64.dmg`;
/** The new desktop app (Tauri) is a beta: it has its own fixed pre-release so it never touches the
 *  Electron downloads above or what installed apps update from. */
const TAURI_DOWNLOADS =
  "https://github.com/tobioyinlola/Interview/releases/download/tauri-latest";
export const TAURI_WINDOWS_DOWNLOAD_URL = `${TAURI_DOWNLOADS}/InterviewMeet-Tauri-Setup.exe`;
export const TAURI_MAC_DOWNLOAD_URL = `${TAURI_DOWNLOADS}/InterviewMeet-Tauri-mac-arm64.dmg`;
/** The Android app lives on its own fixed release so a new desktop release never hides it. */
export const ANDROID_DOWNLOAD_URL =
  "https://github.com/tobioyinlola/Interview/releases/download/android-latest/InterviewMeet-android.apk";
