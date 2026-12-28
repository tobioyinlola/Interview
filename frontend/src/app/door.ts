import { apiFetch } from "../api/client";

/** The back office has a private address: WEBSITE/<long random key>/admin. The key is nowhere in this
 *  code. A first part of the address that looks like one is shown to the server, and only when the
 *  server knows it does the back office exist at all. */
let key: string | null = null;

const LOOKS_LIKE_A_KEY = /^\/([A-Za-z0-9_-]{20,64})(?:\/|$)/;

export const doorIsOpen = () => key !== null;
export const doorKey = () => key;
export const setDoor = (k: string | null) => {
  key = k;
};

/** Where the app starts: the back office's address when this is it, else nothing. */
export async function openDoor(path: string): Promise<string | undefined> {
  const found = LOOKS_LIKE_A_KEY.exec(path)?.[1];
  if (!found) return undefined;
  try {
    await apiFetch("/api/door", {
      method: "POST",
      body: JSON.stringify({ key: found }),
    });
  } catch {
    return undefined;
  }
  key = found;
  return `/${found}`;
}
