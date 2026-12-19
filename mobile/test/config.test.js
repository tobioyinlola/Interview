"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const read = (p) => fs.readFileSync(path.join(__dirname, "..", p), "utf8");

test("the app id is the same in the config, Android and iOS", () => {
  const id = "com.interviewmeet.app";
  assert.match(read("capacitor.config.ts"), new RegExp(`appId: "${id}"`));
  assert.match(read("android/app/build.gradle"), new RegExp(`applicationId "${id}"`));
  assert.match(read("ios/App/App.xcodeproj/project.pbxproj"), new RegExp(`PRODUCT_BUNDLE_IDENTIFIER = ${id.replace(/\./g, "\\.")}`));
});

test("the app carries its own interface instead of loading a website", () => {
  const c = read("capacitor.config.ts");
  assert.match(c, /webDir: "www"/);
  assert.doesNotMatch(c, /server:\s*{[^}]*\burl:/); // no remote address to load
  assert.match(c, /androidScheme: "https"/);
  assert.match(c, /cleartext: false/);
});

test("the interface build only accepts an https site (or localhost)", () => {
  const b = fs.readFileSync(path.join(__dirname, "..", "..", "scripts", "build-app-ui.js"), "utf8");
  assert.match(b, /must be https/);
  assert.match(read("package.json"), /"build:web": "node \.\.\/scripts\/build-app-ui\.js www"/);
});

test("the sign-in token and the opening hand-off use plugins that are installed", () => {
  const pkg = JSON.parse(read("package.json"));
  assert.ok(pkg.dependencies["@capacitor/preferences"]);
  assert.ok(pkg.dependencies["@capacitor/splash-screen"]);
});

test("Android does not allow plain http and asks for no risky permissions", () => {
  const m = read("android/app/src/main/AndroidManifest.xml");
  assert.doesNotMatch(m, /usesCleartextTraffic="true"/);
  assert.doesNotMatch(m, /READ_SMS|READ_CONTACTS|ACCESS_FINE_LOCATION|CAMERA|READ_EXTERNAL_STORAGE/);
});

test("both phone apps can be opened by interviewmeet:// (the hand-back after Google sign-in)", () => {
  assert.match(read("android/app/src/main/AndroidManifest.xml"), /android:scheme="interviewmeet" android:host="auth"/);
  assert.match(read("android/app/src/main/AndroidManifest.xml"), /android.intent.category.BROWSABLE/);
  assert.match(read("ios/App/App/Info.plist"), /<key>CFBundleURLSchemes<\/key>\s*<array>\s*<string>interviewmeet<\/string>/);
});

test("the browser and app plugins the sign-in uses are installed", () => {
  const pkg = JSON.parse(read("package.json"));
  assert.ok(pkg.dependencies["@capacitor/browser"]);
  assert.ok(pkg.dependencies["@capacitor/app"]);
});

test("interface updates talk only to our own releases, never the plugin maker's cloud", () => {
  const c = read("capacitor.config.ts");
  assert.match(c, /autoUpdate: false/);
  for (const key of ["updateUrl", "statsUrl", "channelUrl"]) assert.match(c, new RegExp(`${key}: ""`));
  assert.match(c, /resetWhenUpdate: true/); // a new install starts from its own interface, never an older downloaded one
  assert.ok(JSON.parse(read("package.json")).dependencies["@capgo/capacitor-updater"]);
});

test("the app can install its own update, and only asks for what that needs", () => {
  const m = read("android/app/src/main/AndroidManifest.xml");
  assert.match(m, /android.permission.REQUEST_INSTALL_PACKAGES/);
  assert.match(read("android/app/src/main/java/com/interviewmeet/app/MainActivity.java"), /registerPlugin\(AppInstallerPlugin\.class\)/);
  const j = read("android/app/src/main/java/com/interviewmeet/app/AppInstallerPlugin.java");
  assert.match(j, /@CapacitorPlugin\(name = "AppInstaller"\)/);
  assert.match(j, /releases\/download\//); // only this project's release downloads
  assert.match(j, /SHA-256/); // the download is checked before it is installed
  assert.match(j, /sameSigner/); // and refused early if Android would refuse it
  assert.match(m, /fileprovider/);
});

test("Android builds can be signed with one fixed key, and the build says which one it used", () => {
  const g = read("android/app/build.gradle");
  assert.match(g, /ANDROID_KEYSTORE_FILE/);
  const wf = fs.readFileSync(path.join(__dirname, "..", "..", ".github", "workflows", "mobile.yml"), "utf8");
  assert.match(wf, /signing key/i);
  assert.match(wf, /apksigner/);
});

test("live interviews on the phone can use the microphone, and nothing riskier is asked for", () => {
  const m = read("android/app/src/main/AndroidManifest.xml");
  assert.match(m, /android.permission.RECORD_AUDIO/);
  assert.doesNotMatch(m, /android.permission.CAMERA|READ_CONTACTS|READ_SMS|ACCESS_FINE_LOCATION/);
  assert.match(read("ios/App/App/Info.plist"), /<key>NSMicrophoneUsageDescription<\/key>\s*<string>[^<]{20,}<\/string>/);
});

test("mobile apps strictly enforce screen capture and proctoring protection", () => {
  const mainJava = read("android/app/src/main/java/com/interviewmeet/app/MainActivity.java");
  assert.match(mainJava, /FLAG_SECURE/);

  const appDelegate = read("ios/App/App/AppDelegate.swift");
  assert.match(appDelegate, /capturedDidChangeNotification/);
  assert.match(appDelegate, /showPrivacyShield/);
});

test("the tab bar is drawn by the phone's own system on both platforms, inside the protected window", () => {
  const java = read("android/app/src/main/java/com/interviewmeet/app/NativeChromePlugin.java");
  assert.match(java, /@CapacitorPlugin\(name = "NativeChrome"\)/);
  assert.match(java, /BottomNavigationView/);
  assert.match(read("android/app/src/main/java/com/interviewmeet/app/MainActivity.java"), /registerPlugin\(NativeChromePlugin\.class\)/);
  assert.match(read("android/app/build.gradle"), /com\.google\.android\.material:material/);
  for (const icon of ["home", "apply", "send", "history"]) {
    assert.ok(fs.existsSync(path.join(__dirname, "..", `android/app/src/main/res/drawable/ic_tab_${icon}.xml`)), icon);
  }
  const swift = read("ios/App/App/AppDelegate.swift");
  assert.match(swift, /class NativeChromePlugin: CAPPlugin/);
  assert.match(swift, /UITabBar/);
  assert.match(swift, /registerPluginInstance\(NativeChromePlugin\(\)\)/);
  // the bar must never weaken screen protection
  assert.match(read("android/app/src/main/java/com/interviewmeet/app/MainActivity.java"), /FLAG_SECURE/);
  assert.doesNotMatch(java, /clearFlags|FLAG_SECURE/);
});
