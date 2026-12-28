import { lazy, type ComponentType } from "react";

const RELOADED = "im-reloaded-for-update";

/** Pages load when they are first visited, so the first download stays small. After a new version is
 *  published the old files are gone: a page that will not load is fetched again with one reload. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function lazyPage<K extends string, C extends ComponentType<any>>(
  load: () => Promise<Record<K, C>>,
  name: K,
) {
  const get = async () => {
    try {
      const page = await load();
      sessionStorage.removeItem(RELOADED);
      return { default: page[name] };
    } catch (e) {
      if (navigator.onLine && !sessionStorage.getItem(RELOADED)) {
        sessionStorage.setItem(RELOADED, "1");
        window.location.reload();
        return new Promise<never>(() => {}); // the page is about to go away
      }
      throw e;
    }
  };
  return Object.assign(lazy(get), {
    /** Fetch it now, so opening it later is instant. */
    preload: () => void load().catch(() => {}),
  });
}

/** Fetch pages one after another when the browser has nothing better to do. */
export function preloadWhenIdle(pages: { preload: () => void }[]) {
  const wait =
    window.requestIdleCallback ?? ((f: () => void) => setTimeout(f, 400));
  const next = (i: number) => {
    if (i >= pages.length) return;
    wait(() => {
      pages[i].preload();
      next(i + 1);
    });
  };
  next(0);
}
