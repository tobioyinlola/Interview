import * as Crypto from "expo-crypto";
import Constants from "expo-constants";
import { getCalendars, getLocales } from "expo-localization";
import { Dimensions, Platform } from "react-native";

import { loadToken, saveToken, token } from "./session";

export const API_URL: string = Constants.expoConfig?.extra?.apiUrl ?? "";
/** The website, for pages opened in a browser. */
export const SITE_URL: string = Constants.expoConfig?.extra?.siteUrl ?? "";

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

/** A coarse, hashed description of the phone, the same idea as the website's: it stops people
 *  inviting themselves and says nothing about who they are. */
let print: string | undefined;
async function fingerprint(): Promise<string | undefined> {
  if (print) return print;
  try {
    const { width, height } = Dimensions.get("screen");
    const facts = [
      [width, height].sort((a, b) => b - a).join("x"),
      getCalendars()[0]?.timeZone ?? "",
      getLocales()[0]?.languageTag ?? "",
      Platform.OS,
      String(Platform.Version ?? ""),
    ].join("|");
    print = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, facts);
  } catch {
    /* requests go without it */
  }
  return print;
}

/** Called when the server says the saved sign-in is no longer good. */
let onSignedOut: () => void = () => {};
export const whenSignedOut = (fn: () => void) => {
  onSignedOut = fn;
};

export async function api<T>(
  path: string,
  init: {
    method?: string;
    body?: unknown;
    raw?: Uint8Array;
    text?: boolean; // the answer is plain text, not JSON
    headers?: Record<string, string>;
  } = {},
): Promise<T> {
  await loadToken();
  const sent = token();
  const headers: Record<string, string> = {
    "x-client": "app", // asks for the sign-in as a token instead of a cookie
    "x-requested-with": "meet-practice",
    ...init.headers,
  };
  if (sent) headers.authorization = `Bearer ${sent}`;
  const fp = await fingerprint();
  if (fp) headers["x-device-fp"] = fp;
  if (init.body !== undefined) headers["content-type"] = "application/json";
  let res: Response;
  try {
    res = await fetch(API_URL + path, {
      method: init.method ?? "GET",
      headers,
      credentials: "omit",
      body: (init.raw ?? (init.body === undefined ? undefined : JSON.stringify(init.body))) as
        BodyInit | undefined,
    });
  } catch {
    throw new ApiError(0, "network", "You're offline. Check your connection and try again.");
  }
  const fresh = res.headers.get("x-session-token");
  if (fresh) await saveToken(fresh);
  if (!res.ok) {
    let code = "unknown";
    let message = "Something went wrong. Try again in a moment.";
    try {
      const { error } = await res.json();
      code = error?.code ?? code;
      message = error?.message ?? message;
    } catch {
      /* not one of our error bodies */
    }
    // only if it was this sign-in that was refused: not one made since, nor a mistyped password
    if (res.status === 401 && code !== "wrong_password" && sent && sent === token()) {
      await saveToken(null);
      onSignedOut();
    }
    throw new ApiError(res.status, code, message);
  }
  if (res.status === 204) return undefined as T;
  return (init.text ? await res.text() : await res.json()) as T;
}

/** The employer's page as it is now, as a picture the phone can show, and its name (`at`). Null when
 *  there is none newer than `after`. */
export async function livePicture(after: number): Promise<{ uri: string; at: number } | null> {
  await loadToken();
  const res = await fetch(`${API_URL}/api/autoapply/run/live.jpg?after=${after}`, {
    headers: {
      "x-client": "app",
      "x-requested-with": "meet-practice",
      ...(token() ? { authorization: `Bearer ${token()}` } : {}),
    },
    credentials: "omit",
  });
  if (res.status !== 200) return null;
  const at = Number(res.headers.get("x-taken-at")) || 0;
  const blob = await res.blob();
  const uri = await new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(new Error("picture"));
    r.readAsDataURL(blob);
  });
  return { uri, at };
}

export const post = <T>(path: string, body?: unknown) => api<T>(path, { method: "POST", body });
export const put = <T>(path: string, body: unknown) => api<T>(path, { method: "PUT", body });
