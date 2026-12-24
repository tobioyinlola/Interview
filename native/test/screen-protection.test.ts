import fs from "node:fs";
import path from "node:path";

const read = (p: string) => fs.readFileSync(path.join(__dirname, "..", p), "utf8");
const RULE = "App must be hidden from screen sharing, proctoring or monitoring tools at all times.";
const { protect } = require("../plugins/with-screen-protection");

const ACTIVITY = `class MainActivity : ReactActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(null)
  }
}`;

describe("the app is hidden from screen capture at all times", () => {
  it("is switched on in the app's configuration, with no condition", () => {
    const { expo } = require("../app.config.js");
    expect(expo.plugins).toContain("./plugins/with-screen-protection");
  });

  it("Android: the window is secure before anything is drawn", () => {
    const out = protect(ACTIVITY);
    expect(out).toContain(RULE);
    expect(out.indexOf("LayoutParams.FLAG_SECURE")).toBeGreaterThan(0);
    expect(out.indexOf("FLAG_SECURE")).toBeLessThan(out.indexOf("super.onCreate"));
    expect(protect(out)).toBe(out); // once only
  });

  it("Android: the build fails rather than make an unprotected app", () => {
    expect(() => protect("class MainActivity {}")).toThrow(/Screen protection/);
  });

  it("iPhone: covers recordings, mirroring and the app switcher, above every other window", () => {
    const swift = read("modules/screen-shield/ios/ScreenShieldSubscriber.swift");
    for (const part of [
      RULE,
      "UIScreen.capturedDidChangeNotification",
      "scene.screen.isCaptured",
      "UIScene.willDeactivateNotification",
      "windowLevel = .alert + 1",
    ])
      expect(swift).toContain(part);
    expect(read("modules/screen-shield/expo-module.config.json")).toContain(
      "ScreenShieldSubscriber",
    );
  });

  it("nothing in the app turns it off", () => {
    const walk = (d: string): string[] =>
      fs
        .readdirSync(d, { withFileTypes: true })
        .flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
    for (const f of walk(path.join(__dirname, "../src")))
      expect(fs.readFileSync(f, "utf8")).not.toMatch(
        /clearFlags|allowScreenCapture|ExperimentalStack/,
      );
  });

  it("listening to a call takes sound only, never a picture of the screen", () => {
    const kotlin = read(
      "modules/call-audio/android/src/main/java/com/interviewmeet/callaudio/CallAudioModule.kt",
    );
    expect(kotlin).toContain("setAudioPlaybackCaptureConfig");
    expect(kotlin).not.toMatch(/createVirtualDisplay|ImageReader|FLAG_SECURE/);
  });
});
