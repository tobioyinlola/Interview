import { useEffect, useState } from "react";

import { isNativeApp } from "../../app/native";
import { LogoLoader } from "../../ui/Loading";
import { hideNativeSplash } from "./nativeSplash";

const KEY = "im-splash";
const HOLD_MS = 1700; // one turn of the logo, then it lifts away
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

/** The apps' opening: the logo takes one turn with the name rising under it, then the app appears
 *  (or, if it is not ready, the same logo keeps turning in the same place). Tap to skip. */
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
      className={`ql-full sp ${phase === "out" ? "sp-out" : ""}`}
      data-testid="splash"
      aria-hidden="true"
      onClick={() => setPhase("out")}
    >
      <LogoLoader className="h-24 w-24" />
      <p className="sp-word">
        {WORD.split("").map((ch, i) => (
          <span key={i} className="sp-letter" style={{ ["--i" as string]: i }}>
            {ch}
          </span>
        ))}
      </p>
    </div>
  );
}
