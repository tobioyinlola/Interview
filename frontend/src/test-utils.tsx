import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render } from "@testing-library/react";
import type { ReactElement } from "react";
import { MemoryRouter } from "react-router-dom";

import { setDoor } from "./app/door";

type Handler = (req: {
  body: unknown;
  headers: Headers;
  query: URLSearchParams;
}) => {
  status?: number;
  json?: unknown;
};

/** Routes "METHOD /path" to handlers and records every call. Unmatched calls fail the test. */
export function mockApi(routes: Record<string, Handler>) {
  const calls: { key: string; body: unknown; headers: Headers }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit = {}) => {
      const { pathname: path, searchParams: query } = new URL(url);
      // usage statistics go out in the background; they are not part of what a screen test is about
      if (path === "/api/analytics/visit")
        return new Response(null, { status: 204 });
      if (path === "/api/analytics/events")
        return new Response('{"accepted":0,"rejected":0}', { status: 202 });
      // announcements are shown on top of every screen; none unless a test says otherwise
      if (
        path === "/api/announcements/active" &&
        !routes["GET /api/announcements/active"]
      )
        return new Response('{"items":[]}', { status: 200 });
      const key = `${(init.method ?? "GET").toUpperCase()} ${path}`;
      const headers = new Headers(init.headers);
      // JSON bodies are parsed for the handler; a file body (a CV upload) is passed through as is
      const body =
        typeof init.body === "string"
          ? JSON.parse(init.body)
          : (init.body ?? undefined);
      calls.push({ key, body, headers });
      const h = routes[key];
      if (!h) throw new Error(`Unmocked request: ${key}`);
      const { status = 200, json = {} } = h({ body, headers, query });
      return new Response(status === 204 ? null : JSON.stringify(json), {
        status,
      });
    }),
  );
  return calls;
}

export const ME = { id: "u1", email: "me@example.com" };
export const UNAUTH = {
  status: 401,
  json: { error: { code: "not_authenticated", message: "x", request_id: "r" } },
};

export function renderApp(ui: ReactElement, route = "/", door = true) {
  // the back office is only there at its private address: see app/door.ts and door.test.tsx
  setDoor(door && route.startsWith("/admin") ? "test-office-key" : null);
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[route]}>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );
}

/** Pretend to be desktop Chrome with tab capture so the browser gate lets the app render. */
export function stubSupportedBrowser() {
  vi.spyOn(navigator, "userAgent", "get").mockReturnValue(
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/130.0 Safari/537.36",
  );
  Object.defineProperty(navigator, "mediaDevices", {
    value: { getDisplayMedia: () => Promise.resolve() },
    configurable: true,
  });
}

/** A person on the free plan who has invited nobody. */
export const BILLING = {
  sessions_available: 1,
  trial_available: true,
  referral_credits_available: 0,
  paid_credits_available: 0,
  gifted_credits_available: 0,
  payments_enabled: true,
  sessions_free: true,
  referral_code: "abc23xyz",
  referrals_qualified: 0,
  referrals_pending: 0,
  referrals_held: 0,
  referrals_per_reward: 5,
  referrals_to_next_reward: 5,
  referral_reward_credits: 50,
  rewards_earned: 0,
  rewards_redeemable: 0,
  plans_enabled: true,
  free_daily_applications: 3,
  free_application_days: 7,
  free_days_left: 7,
  max_daily_applications: 20,
  daily_applications: 3,
  credits: 0,
  currency: null,
  prices: [
    {
      currency: "NGN",
      offers: [
        { credits: 50, amount: 500_000 },
        { credits: 110, amount: 1_000_000 },
        { credits: 250, amount: 2_100_000 },
      ],
    },
    {
      currency: "USD",
      offers: [
        { credits: 50, amount: 500 },
        { credits: 110, amount: 1000 },
        { credits: 250, amount: 2100 },
      ],
    },
  ],
};
