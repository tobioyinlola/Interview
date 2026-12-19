/** The phone app's tab bar, drawn by the operating system (Android's Material bottom navigation, the
 *  iPhone's UITabBar) instead of by this page. The page says which tabs exist and which is selected;
 *  the system says when one is tapped and how much room the bar takes at the bottom. Where the
 *  native plugin is missing (an older installed app, the website) nothing here does anything and
 *  the page draws its own bar. */

export interface NativeTab {
  id: string;
  label: string;
  /** home | apply | send | history */
  icon: string;
}

interface Listener {
  remove: () => void;
}

interface NativeChromePlugin {
  show(o: { tabs: NativeTab[]; selected: string }): Promise<void>;
  select(o: { id: string }): Promise<void>;
  hide(): Promise<void>;
  addListener(
    event: "tabSelected" | "tabReselected",
    fn: (e: { id: string }) => void,
  ): Promise<Listener> | Listener;
  addListener(
    event: "layout",
    fn: (e: { padding: number }) => void,
  ): Promise<Listener> | Listener;
}

export function nativeChrome(): NativeChromePlugin | undefined {
  if (typeof window === "undefined") return undefined;
  const cap = window.Capacitor;
  if (cap?.isNativePlatform?.() !== true) return undefined;
  const plugin = (cap.Plugins as { NativeChrome?: NativeChromePlugin })
    ?.NativeChrome;
  return plugin && typeof plugin.show === "function" ? plugin : undefined;
}

/** The CSS variable holding the room the native bar takes (a length, `0px` when there is none). */
export const TAB_PADDING_VAR = "--native-tab-padding";
