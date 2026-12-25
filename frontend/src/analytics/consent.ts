import { useSyncExternalStore } from "react";

import { isNativeApp } from "../app/native";

/** What a visitor said to the cookie question on the website.
 *
 *  Nothing optional is stored or sent until they accept: no usage statistics, no random id for them and
 *  no note of the advert or post that brought them. What the site needs to work (signing in, safety,
 *  their own settings) is not part of the question. The installed apps are not a website: there the
 *  switch in Settings is the choice. */
export type Choice = "all" | "needed";

const KEY = "im-cookie-choice";
/** Raise this when something new is stored that people have not been asked about: they are asked again. */
const VERSION = 1;
const ASK_AGAIN_MS = 365 * 24 * 60 * 60 * 1000;

let now: Choice | null | undefined; // undefined: not read yet
let open = false; // the question was opened again from the footer or the cookie page
const listeners = new Set<() => void>();

function read(): Choice | null {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "null") as {
      v?: number;
      choice?: string;
      at?: number;
    } | null;
    if (!saved || saved.v !== VERSION) return null;
    if (Date.now() - Number(saved.at) > ASK_AGAIN_MS) return null;
    return saved.choice === "all" || saved.choice === "needed"
      ? saved.choice
      : null;
  } catch {
    return null; // unreadable, or storage is blocked: nobody agreed to anything
  }
}

export function cookieChoice(): Choice | null {
  if (now === undefined) now = read();
  return now;
}

/** May optional things be stored on this device? */
export const mayRemember = (): boolean =>
  isNativeApp() || cookieChoice() === "all";

const tell = () => listeners.forEach((l) => l());

export function chooseCookies(choice: Choice): void {
  now = choice;
  open = false;
  try {
    localStorage.setItem(
      KEY,
      JSON.stringify({ v: VERSION, choice, at: Date.now() }),
    );
  } catch {
    /* storage is blocked: the answer lasts until the page closes */
  }
  tell();
}

/** Ask again, for someone who wants to change their answer. */
export function askAboutCookies(): void {
  open = true;
  tell();
}

export function onCookieChoice(l: () => void): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

export const useCookieChoice = () =>
  useSyncExternalStore(onCookieChoice, cookieChoice);
export const useAskedAgain = () =>
  useSyncExternalStore(onCookieChoice, () => open);

/** For tests. */
export function resetConsent(): void {
  now = undefined;
  open = false;
}
