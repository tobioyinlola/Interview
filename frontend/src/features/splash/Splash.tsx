import { useEffect, useState } from "react";

import { isNativeApp } from "../../app/native";
import { LogoMark } from "../landing/Logo";
import { hideNativeSplash } from "./nativeSplash";

const KEY = "im-splash";
const HOLD_MS = 1500; // how long the sequence plays before it lifts away
const EXIT_MS = 400;

/** Should the opening animation play? Once per launch of an installed app: not on the website, not
 *  when the browser has just handed a sign-in back to the app (that must not be delayed), and not
 *  again as the person moves around. */
function shouldPlay(): boolean {
  if (!isNativeApp()) return false;
  if (
    import.meta.env.MODE === "test" &&
    !(window as { __splash?: boolean }).__splash
  )
    return false;
  if (/^\/(auth\/app|login\/verify)/.test(window.location.pathname))
    return false;
  try {
    if (sessionStorage.getItem(KEY)) return false;
    sessionStorage.setItem(KEY, "done");
  } catch {
    /* no memory: it plays, and a reload plays it again */
  }
  return true;
}

const WORD = "RoleQuiver";

/** The apps' opening animation: the logo draws itself in, then the app appears. Tap to skip. */
export function Splash() {
  const [phase, setPhase] = useState<"play" | "out" | "gone">(() =>
    shouldPlay() ? "play" : "gone",
  );
  useEffect(() => {
    hideNativeSplash(); // our first frame is up: let the phone's own splash fade into it
  }, []);
  useEffect(() => {
    if (phase !== "play") return;
    const t = setTimeout(() => setPhase("out"), HOLD_MS);
    return () => clearTimeout(t);
  }, [phase]);
  useEffect(() => {
    if (phase !== "out") return;
    const t = setTimeout(() => setPhase("gone"), EXIT_MS);
    return () => clearTimeout(t);
  }, [phase]);
  if (phase === "gone") return null;
  return (
    <div
      className={`sp ${phase === "out" ? "sp-out" : ""}`}
      data-testid="splash"
      aria-hidden="true"
      onClick={() => setPhase("out")}
    >
      <div className="sp-stage">
        <LogoMark
          className="h-20 w-20"
          ringClass="sp-ring"
          blockClass="sp-block"
        />
        <p className="sp-word">
          {WORD.split("").map((ch, i) => (
            <span
              key={i}
              className="sp-letter"
              style={{ ["--i" as string]: i }}
            >
              {ch}
            </span>
          ))}
        </p>
      </div>
    </div>
  );
}
