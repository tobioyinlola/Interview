import { server, storage } from "./setup";

import { createHash } from "node:crypto";

import { api, whenSignedOut } from "@/lib/api";
import { finishSignIn, newChallenge } from "@/lib/browser";
import { days, naira, salary } from "@/lib/format";
import { saveToken, token } from "@/lib/session";

beforeEach(() => saveToken(null));

it("keeps the sign-in the server gives in the phone's locked storage and sends it back", async () => {
  const calls = server({
    "POST /api/auth/login": () => ({
      json: { id: "1" },
      headers: { "x-session-token": "tok-1" },
    }),
    "GET /api/me": () => ({ json: { id: "1" } }),
  });
  await api("/api/auth/login", {
    method: "POST",
    body: { email: "a@example.com", password: "x" },
  });
  expect(storage.get("im-session-token")).toBe("tok-1");
  await api("/api/me");
  expect(calls[0].headers["x-client"]).toBe("app");
  expect(calls[0].headers.authorization).toBeUndefined();
  expect(calls[0].headers["x-device-fp"]).toMatch(/^[0-9a-f]{64}$/);
  expect(calls[1].headers.authorization).toBe("Bearer tok-1");
});

it("signs out when the server no longer accepts the sign-in", async () => {
  await saveToken("old");
  const out = jest.fn();
  whenSignedOut(out);
  server({
    "GET /api/me": () => ({
      status: 401,
      json: { error: { message: "Sign in." } },
    }),
  });
  await expect(api("/api/me")).rejects.toThrow("Sign in.");
  expect(token()).toBeNull();
  expect(out).toHaveBeenCalledTimes(1);
});

it("a wrong password is an error, not a sign-out", async () => {
  const out = jest.fn();
  whenSignedOut(out);
  server({
    "POST /api/auth/login": () => ({
      status: 401,
      json: { error: { message: "Incorrect." } },
    }),
  });
  await expect(api("/api/auth/login", { method: "POST", body: {} })).rejects.toThrow("Incorrect.");
  expect(out).not.toHaveBeenCalled();
});

it("says so plainly when there is no connection, and stays signed in", async () => {
  await saveToken("keep");
  global.fetch = jest.fn().mockRejectedValue(new TypeError("Network request failed"));
  await expect(api("/api/me")).rejects.toThrow("You're offline");
  expect(token()).toBe("keep");
});

it("sends only the hash of the sign-in secret ahead, and uses the secret once", async () => {
  const challenge = await newChallenge();
  expect(challenge).toMatch(/^[A-Za-z0-9_-]{43}$/);
  const calls = server({
    "POST /api/auth/app-exchange": () => ({
      json: {},
      headers: { "x-session-token": "t2" },
    }),
  });
  await finishSignIn("the-one-time-code-1234");
  const { verifier } = calls[0].body as { verifier: string };
  expect(verifier).toMatch(/^[A-Za-z0-9_-]{43,128}$/); // what the server accepts
  expect(createHash("sha256").update(verifier).digest("base64url")).toBe(challenge);
  expect(token()).toBe("t2");
  await expect(finishSignIn("the-one-time-code-1234")).rejects.toThrow("expired");
  expect(calls).toHaveLength(1);
});

it("writes money and days", () => {
  expect(naira(2_143_000)).toBe("₦21,430");
  expect(naira(71_428)).toBe("₦714");
  expect(naira(0)).toBe("₦0");
  expect(days(1)).toBe("1 day");
});

it("writes a salary only from the employer's own figures", () => {
  const usd = { salary_currency: "USD", salary_period: "year" };
  expect(salary({ ...usd, salary_min: 95000, salary_max: 120000 })).toEqual([
    "$95,000 – $120,000",
    "year",
  ]);
  expect(salary({ ...usd, salary_min: 95000 })).toEqual(["From $95,000", "year"]);
  expect(salary({ salary_max: 900, salary_currency: "KES" })).toEqual(["Up to KES 900", null]);
  expect(salary(usd)).toBeNull();
});
