import { isDesktopApp } from "./desktop";

export interface CapacitorGlobal {
  isNativePlatform?: () => boolean;
  getPlatform?: () => string;
  Plugins?: Record<string, unknown>;
}

declare global {
  interface Window {
    Capacitor?: CapacitorGlobal;
  }
}

/** True inside the InterviewMeet phone app (the Capacitor shell injects `window.Capacitor`). */
export function isMobileApp(): boolean {
  return (
    typeof window !== "undefined" &&
    window.Capacitor?.isNativePlatform?.() === true
  );
}

/** The iPhone and iPad app, where paying outside the App Store may not be offered. */
export function isIosApp(): boolean {
  return isMobileApp() && window.Capacitor?.getPlatform?.() === "ios";
}

/** Either native shell. Google blocks its sign-in inside embedded web views, so both hide it. */
export function isNativeApp(): boolean {
  return isDesktopApp() || isMobileApp();
}
