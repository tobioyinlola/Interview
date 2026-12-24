import { server } from "./setup";

import { QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import type { ReactElement } from "react";
import { Platform, Text } from "react-native";

import { client, signOut, useBilling, useMe } from "@/lib/data";
import { saveToken } from "@/lib/session";

const mockRouter = {
  push: jest.fn(),
  replace: jest.fn(),
  dismissTo: jest.fn(),
};
let mockParams: Record<string, string> = {};
jest.mock("expo-router", () => ({
  useRouter: () => mockRouter,
  useLocalSearchParams: () => mockParams,
  Stack: { Screen: () => null },
}));

import Application from "@/app/application/[id]";
import Home from "@/app/(tabs)/index";
import Search from "@/app/search";
import Invite from "@/app/invite";
import Plan from "@/app/plan";
import Setup from "@/app/setup/[step]";
import SignUp from "@/app/sign-up";

const show = (ui: ReactElement) =>
  render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);

const BILLING = {
  referral_code: "abc23xyz",
  referrals_qualified: 5,
  referrals_pending: 1,
  referrals_held: 0,
  referrals_per_reward: 5,
  referral_reward_days: 7,
  rewards_redeemable: 1,
  plan: "free",
  plans_enabled: true,
  payments_enabled: true,
  free_daily_applications: 3,
  pro_daily_applications: 20,
  daily_applications: 3,
  wallet_kobo: 0,
  days_left: 0,
  day_price_kobo: 71_428,
  offers: [
    { days: 7, amount_kobo: 500_000 },
    { days: 30, amount_kobo: 2_143_000 },
  ],
};

beforeEach(async () => {
  client.setDefaultOptions({ queries: { retry: false } });
  client.clear();
  await saveToken("tok");
  jest.clearAllMocks();
});
afterEach(() => client.clear());

it("signs up with a referral code, only after agreeing", async () => {
  const calls = server({
    "GET /api/auth/providers": () => ({ json: { google: false } }),
    "POST /api/auth/signup": () => ({ status: 202, json: { status: "sent" } }),
  });
  await show(<SignUp />);
  await fireEvent.changeText(screen.getByLabelText("Full name"), "Ada Okoye");
  await fireEvent.changeText(screen.getByLabelText("Email address"), "ada@example.com");
  await fireEvent.changeText(screen.getByLabelText("Password"), "correct horse!");
  await fireEvent.changeText(screen.getByLabelText("Referral code (optional)"), "ABC23XYZ");
  const button = screen.getByRole("button", { name: "Create account" });
  await fireEvent.press(button);
  expect(calls.some((c) => c.key.includes("signup"))).toBe(false);
  await fireEvent(
    screen.getByLabelText("I agree to the Terms and the Privacy Notice"),
    "valueChange",
    true,
  );
  await fireEvent.press(screen.getByRole("button", { name: "Create account" }));
  expect(await screen.findByText("Confirm your address")).toBeTruthy();
  const sent = calls.find((c) => c.key.includes("signup"))!.body as Record<string, string>;
  expect(sent.ref).toBe("ABC23XYZ");
  expect(sent.app_challenge).toMatch(/^[\w-]{43}$/);
});

it("shows the referral code and claims the free days", async () => {
  let b = { ...BILLING };
  server({
    "GET /api/billing": () => ({ json: b }),
    "POST /api/billing/redeem": () => {
      b = { ...b, rewards_redeemable: 0 };
      return { json: b };
    },
  });
  await show(<Invite />);
  expect(await screen.findByText("ABC23XYZ")).toBeTruthy();
  expect(screen.getByText("5 of 5 friends")).toBeTruthy();
  await fireEvent.press(screen.getByRole("button", { name: "Claim 7 days of Pro" }));
  expect(await screen.findByText("Added to your wallet.")).toBeTruthy();
});

it.each([
  ["android", true],
  ["ios", false],
] as const)("on %s, paying in the app is offered: %s", async (os, offered) => {
  const old = Platform.OS;
  Platform.OS = os;
  server({
    "GET /api/billing": () => ({ json: BILLING }),
    "GET /api/billing/history": () => ({ json: [] }),
  });
  await show(<Plan />);
  expect(await screen.findByText("You're on Free")).toBeTruthy();
  expect(!!screen.queryByRole("button", { name: "Top up 7 days" })).toBe(offered);
  Platform.OS = old;
});

it("answers a question that holds an application up", async () => {
  mockParams = { id: "a1" };
  const calls = server({
    "GET /api/autoapply/applications/a1": () => ({
      json: {
        id: "a1",
        status: "needs_input",
        posting: {
          title: "Designer",
          company: "Acme",
          region: null,
          application_url: null,
        },
        needs_input: [
          {
            kind: "answer",
            field: "notice",
            question: "Notice period?",
            reason: "The form asks.",
          },
        ],
        match: {},
        package: null,
        proof: null,
        skip_reason: null,
        recruiting_stage: null,
        history: [],
      },
    }),
    "POST /api/autoapply/applications/a1/answer": () => ({ json: {} }),
  });
  await show(<Application />);
  await fireEvent.changeText(await screen.findByLabelText("Your answer"), "Two weeks");
  await fireEvent.press(screen.getByRole("button", { name: "Save and continue" }));
  await waitFor(() =>
    expect(calls.find((c) => c.key.endsWith("/answer"))?.body).toEqual({
      field: "notice",
      value: "Two weeks",
      save_for_reuse: false,
    }),
  );
});

it("saves what they want and keeps choices this app does not show", async () => {
  mockParams = { step: "role" };
  const calls = server({
    "GET /api/autoapply/profile": () => ({
      json: {
        version: 3,
        criteria: {
          roles: [{ value: "Designer", required: true }],
          locations: [{ value: "Nigeria", required: true }],
          industries: [{ value: "Fintech", required: false }],
        },
        timezone: "Africa/Lagos",
        active_hours: { start: 9, end: 18 },
        channels: { form: true, email: true, outreach: false },
        daily_application_cap: 5,
        daily_outreach_cap: 2,
      },
    }),
    "GET /api/me": () => ({ json: { id: "1" } }),
    "GET /api/notes": () => ({ json: { role: "", content: "cv" } }),
    "PUT /api/autoapply/profile": () => ({ json: {} }),
  });
  await show(<Setup />);
  await fireEvent.changeText(await screen.findByLabelText("Type a country or region"), "ghan");
  await fireEvent.press(screen.getByRole("button", { name: "Ghana" }));
  await fireEvent.press(screen.getByRole("button", { name: "Next" }));
  await waitFor(() => expect(mockRouter.push).toHaveBeenCalledWith("/setup/schedule"));
  const body = calls.find((c) => c.key === "PUT /api/autoapply/profile")!.body as {
    criteria: Record<string, { value: string }[]>;
    channels: object;
    active_hours: object;
  };
  expect(body.criteria.locations.map((x) => x.value)).toEqual(["Nigeria", "Ghana"]);
  expect(body.criteria.industries).toEqual([{ value: "Fintech", required: false }]);
  expect(body.channels).toEqual({ form: true, email: true, outreach: false });
  expect(body.active_hours).toEqual({ start: 9, end: 18 });
  await act(async () => {});
});

it("signing out is noticed by the screen that is open, and forgets everything else", async () => {
  server({
    "GET /api/me": () => ({ json: { id: "1", full_name: "Ada" } }),
    "GET /api/billing": (c) => (c.headers.authorization ? { json: BILLING } : { status: 401 }),
    "POST /api/auth/logout": () => ({ json: {} }),
  });
  const Who = () => {
    useBilling();
    return <Text>{useMe().data ? "signed in" : "nobody"}</Text>;
  };
  await show(<Who />);
  expect(await screen.findByText("signed in")).toBeTruthy();
  await act(() => signOut());
  expect(await screen.findByText("nobody")).toBeTruthy();
  expect(client.getQueryData(["billing"])).toBeUndefined();
});

const JOB = {
  id: "j1",
  status: "submitted",
  saved: false,
  posting: {
    title: "Motion Designer",
    company: "Bright Labs",
    region: "Lagos",
    arrangement: "remote",
    contract: "full_time",
    seniority: null,
    summary: "Craft intuitive experiences.",
    salary_min: 4500,
    salary_max: 6000,
    salary_currency: "USD",
    salary_period: "month",
  },
  needs_input: [],
  recruiting_stage: null,
};
const HOME = {
  "GET /api/me": () => ({ json: { id: "1", full_name: "Ada Okoye", autoapply: true } }),
  "GET /api/notes": () => ({ json: { content: "cv", role: "" } }),
  "GET /api/autoapply/dashboard": () => ({
    json: {
      campaign: { state: "active" },
      needs_input: [],
      usage: { applications_used: 1, applications_cap: 3 },
    },
  }),
  "GET /api/autoapply/applications": () => ({ json: { items: [JOB], next_cursor: null } }),
};

it("shows a job with its salary, and bookmarks it", async () => {
  const calls = server({
    ...HOME,
    "POST /api/autoapply/applications/j1/save": () => ({ json: {} }),
  });
  await show(<Home />);
  expect(await screen.findByText("Motion Designer")).toBeTruthy();
  expect(screen.getByText("$4,500 – $6,000")).toBeTruthy();
  expect(await screen.findByText("2 left today")).toBeTruthy();
  await fireEvent.press(screen.getByRole("button", { name: "Save Motion Designer" }));
  expect(
    await screen.findByRole("button", { name: "Remove Motion Designer from saved" }),
  ).toBeTruthy();
  expect(calls.find((c) => c.key.endsWith("/save"))!.body).toEqual({ saved: true });
});

it("puts the bookmark back when the server says no", async () => {
  server({ ...HOME, "POST /api/autoapply/applications/j1/save": () => ({ status: 500 }) });
  await show(<Home />);
  await fireEvent.press(await screen.findByRole("button", { name: "Save Motion Designer" }));
  await waitFor(() =>
    expect(screen.getByRole("button", { name: "Save Motion Designer" })).toBeTruthy(),
  );
});

it("searches, and remembers it for next time", async () => {
  const calls = server({
    "GET /api/autoapply/applications?q=figma": () => ({
      json: { items: [JOB], next_cursor: null },
    }),
  });
  const view = await show(<Search />);
  const box = screen.getByLabelText("Search jobs, companies, or skills");
  await fireEvent.changeText(box, " figma ");
  await fireEvent(box, "submitEditing");
  expect(await screen.findByText("Motion Designer")).toBeTruthy();
  expect(calls).toHaveLength(1);
  await view.unmount();
  await show(<Search />);
  expect(await screen.findByRole("button", { name: "Search figma" })).toBeTruthy();
});
