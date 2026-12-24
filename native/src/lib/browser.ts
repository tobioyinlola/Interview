import * as Crypto from "expo-crypto";
import * as WebBrowser from "expo-web-browser";
import { Platform } from "react-native";

import { API_URL, post } from "./api";
import { store } from "./store";

const KEY = "im-app-verifier";
const MAX_AGE_MS = 30 * 60_000; // an emailed link works for 15 minutes
const RETURN = "interviewmeet://auth";

const b64url = (b64: string) => b64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

/** Makes the secret for a sign-in that finishes in the browser and keeps it here. Only its hash is
 *  sent, so another app that catches the return address gets nothing. */
export async function newChallenge(): Promise<string> {
  const bytes = Crypto.getRandomBytes(48);
  const verifier = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  await store.set(KEY, JSON.stringify({ v: verifier, t: Date.now() }));
  return b64url(
    await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, verifier, {
      encoding: Crypto.CryptoEncoding.BASE64,
    }),
  );
}

/** The secret made for the browser visit that just ended. It works once. */
async function takeVerifier(): Promise<string> {
  const raw = await store.get(KEY);
  await store.remove(KEY); // a secret is used once
  const saved = raw ? (JSON.parse(raw) as { v: string; t: number }) : null;
  if (!saved || Date.now() - saved.t > MAX_AGE_MS)
    throw new Error("That took too long and expired. Please try again.");
  return saved.v;
}

/** Swaps the one-time code from the browser for a sign-in. */
export const finishSignIn = async (code: string) =>
  post("/api/auth/app-exchange", { code, verifier: await takeVerifier() });

/** Swaps the browser's ticket for a connected Gmail. */
export const finishMailbox = async (ticket: string) =>
  post("/api/autoapply/mailbox/finish", { ticket, verifier: await takeVerifier() });

/** Opens a page that ends by coming back to interviewmeet://auth. On iPhone this gives back the
 *  address it returned to; on Android the phone opens the app at /auth itself. */
async function visit(url: string): Promise<string | null> {
  if (Platform.OS === "ios") {
    const r = await WebBrowser.openAuthSessionAsync(url, RETURN);
    return r.type === "success" ? r.url : null;
  }
  await WebBrowser.openBrowserAsync(url);
  return null;
}

/** Google in the phone's real browser (Google refuses to run inside an app). */
export async function openGoogle(query: Record<string, string>): Promise<string | null> {
  const challenge = await newChallenge();
  const q = new URLSearchParams({ ...query, app: "1", challenge });
  return visit(`${API_URL}/api/auth/google/start?${q}`);
}

/** Google's page for sending from their own Gmail. */
export async function openGmail(): Promise<string | null> {
  const { url } = await post<{ connected: boolean; url: string | null }>(
    "/api/autoapply/mailbox/connect",
    { app_challenge: await newChallenge() },
  );
  return url ? visit(url) : null; // with no address it was connected at once (test servers)
}

export const openPage = (url: string) => WebBrowser.openBrowserAsync(url);
