import { useSyncExternalStore } from "react";

import { isMobileApp } from "../app/native";

/** A computer-sized window (or one at least `from` pixels wide) on the website or desktop app. The phone app keeps its own layout,
 *  whatever the size of the device. */
export function useWide(from = 1024): boolean {
  const list = () => window.matchMedia?.(`(min-width: ${from}px)`);
  const wide = useSyncExternalStore(
    (changed) => {
      const m = list();
      m?.addEventListener("change", changed);
      return () => m?.removeEventListener("change", changed);
    },
    () => list()?.matches ?? false,
  );
  return wide && !isMobileApp();
}
