import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";

import {
  nativeChrome,
  TAB_PADDING_VAR,
  type NativeTab,
} from "../../app/nativeChrome";

export interface PhoneTab extends NativeTab {
  to: string;
}

/** The tab that owns a route: the first whose address the route starts with. */
export function tabFor(tabs: PhoneTab[], pathname: string): string {
  const hit = tabs.find(
    (t) => pathname === t.to || pathname.startsWith(t.to + "/"),
  );
  return hit?.id ?? "";
}

/** Shows the system tab bar while the phone layout is on screen and keeps it in step with the route.
 *  Returns true once the system bar is up, so the page can leave out its own. */
export function useNativeTabs(tabs: PhoneTab[], pathname: string): boolean {
  const navigate = useNavigate();
  const [up, setUp] = useState(false);
  const selected = tabFor(tabs, pathname);
  const key = tabs.map((t) => `${t.id}:${t.to}:${t.label}`).join("|");

  // show (and re-show when the tabs change), hide when the layout goes away
  useEffect(() => {
    const chrome = nativeChrome();
    if (!chrome) return;
    let alive = true;
    const listeners: Array<
      Promise<{ remove: () => void }> | { remove: () => void }
    > = [];
    const root = document.documentElement;
    listeners.push(
      chrome.addListener("tabSelected", ({ id }) => {
        const tab = tabs.find((t) => t.id === id);
        if (tab) navigate(tab.to);
      }),
      chrome.addListener("tabReselected", () => {
        window.scrollTo({ top: 0, behavior: "smooth" });
      }),
      chrome.addListener("layout", ({ padding }) => {
        root.style.setProperty(TAB_PADDING_VAR, `${Math.max(0, padding)}px`);
      }),
    );
    chrome
      .show({
        tabs: tabs.map(({ id, label, icon }) => ({ id, label, icon })),
        selected,
      })
      .then(() => alive && setUp(true))
      .catch(() => alive && setUp(false));
    return () => {
      alive = false;
      setUp(false);
      void chrome.hide().catch(() => undefined);
      root.style.removeProperty(TAB_PADDING_VAR);
      for (const l of listeners)
        void Promise.resolve(l).then((x) => x.remove());
    };
    // `selected` is sent separately below; navigating must not rebuild the bar
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, navigate]);

  // the route changed (a link inside a page, the back gesture): move the highlight
  useEffect(() => {
    if (up && selected) void nativeChrome()?.select({ id: selected });
  }, [up, selected]);

  return up;
}
