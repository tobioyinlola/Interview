import { server, storage } from "./setup";

import { QueryClientProvider, notifyManager } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import type { ReactElement } from "react";
import { Keyboard, Linking, Platform, StyleSheet, Text, View } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";

import { client, deleteAccount, signOut, useBilling, useMe } from "@/lib/data";
import { forgetPerson, rememberPerson } from "@/lib/person";
import { saveToken } from "@/lib/session";
import { Screen } from "@/ui/kit";

const mockRouter = {
  push: jest.fn(),
  replace: jest.fn(),
  dismissTo: jest.fn(),
  back: jest.fn(),
};
let mockParams: Record<string, string> = {};
jest.mock("expo-router", () => ({
  useRouter: () => mockRouter,
  useLocalSearchParams: () => mockParams,
  Stack: { Screen: () => null },
}));

import Application from "@/app/application/[id]";
import Founder from "@/app/founder";
import Home from "@/app/(tabs)/index";
import Notifications from "@/app/notifications";
import Search from "@/app/search";
import { Bell } from "@/ui/Bell";
import { TabBar } from "@/ui/TabBar";
import Share from "@/app/share";
import Invite from "@/app/invite";
import Plan from "@/app/plan";
import ApplicationEmail from "@/app/application-email";
import Password from "@/app/password";
import Questions from "@/app/questions";
import Checks from "@/app/checks";
import Ticket from "@/app/support/[id]";
import NewMessage from "@/app/support/new";
import Support from "@/app/support/index";
import DeleteAccount from "@/app/delete-account";
import Filter from "@/app/filter";
import Setup from "@/app/setup/[step]";
import SignIn from "@/app/sign-in";
import SignUp from "@/app/sign-up";
import Welcome from "@/app/welcome";

const show = (ui: ReactElement) =>
  render(
    <GestureHandlerRootView>
      <QueryClientProvider client={client}>{ui}</QueryClientProvider>
    </GestureHandlerRootView>,
  );

const BILLING = {
  referral_code: "abc23xyz",
  referrals_qualified: 5,
  referrals_pending: 1,
  referrals_held: 0,
  referrals_per_reward: 5,
  referral_reward_credits: 50,
  rewards_redeemable: 1,
  plans_enabled: true,
  payments_enabled: true,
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

beforeEach(async () => {
  client.setDefaultOptions({ queries: { retry: false } });
  client.clear();
  await saveToken("tok");
  jest.clearAllMocks();
});
afterEach(() => {
  notifyManager.setScheduler((cb) => setTimeout(cb, 0));
  client.clear();
});

it("signs up with a referral code, only after agreeing", async () => {
  const calls = server({
    "GET /api/auth/providers": () => ({ json: { google: false } }),
    "POST /api/auth/signup": () => ({ status: 202, json: { status: "sent" } }),
  });
  await show(<SignUp />);
  await fireEvent.changeText(screen.getByLabelText("Full name"), "Ada Okoye");
  await fireEvent.changeText(screen.getByLabelText("Email address"), "ada@example.com");
  await fireEvent.press(screen.getByRole("button", { name: /^Country/ }));
  await fireEvent.changeText(screen.getByLabelText("Type a country"), "nigeria");
  await fireEvent.press(screen.getByRole("button", { name: "Nigeria" }));
  await fireEvent.changeText(screen.getByLabelText("Password"), "correct horse!");
  await fireEvent.changeText(screen.getByLabelText("Referral code (optional)"), "ABC23XYZ");
  const button = screen.getByRole("button", { name: "Create account" });
  await fireEvent.press(button);
  expect(calls.some((c) => c.key.includes("signup"))).toBe(false);
  expect(await screen.findByText("Please accept the terms to carry on.")).toBeTruthy();
  await fireEvent(
    screen.getByLabelText("I agree to the Terms and the Privacy Policy"),
    "valueChange",
    true,
  );
  await fireEvent.press(screen.getByRole("button", { name: "Create account" }));
  expect(await screen.findByText("Confirm your address")).toBeTruthy();
  const sent = calls.find((c) => c.key.includes("signup"))!.body as Record<string, string>;
  expect(sent.ref).toBe("ABC23XYZ");
  expect(sent.country).toBe("Nigeria");
  expect(sent.app_challenge).toMatch(/^[\w-]{43}$/);
});

it("sign-up offers Google first, says what to fix, and catches a slip in the address", async () => {
  const calls = server({ "GET /api/auth/providers": () => ({ json: { google: true } }) });
  await show(<SignUp />);
  await screen.findByRole("button", { name: "Continue with Google" });
  const page = JSON.stringify(screen.toJSON());
  expect(page.indexOf("Continue with Google")).toBeLessThan(page.indexOf("Full name"));
  await fireEvent.changeText(screen.getByLabelText("Full name"), "Ada Okoye");
  expect(screen.getByText("Welcome, Ada")).toBeTruthy();
  await fireEvent.changeText(screen.getByLabelText("Email address"), "ada@gmial.com");
  await fireEvent.press(screen.getByRole("button", { name: /Did you mean/ }));
  expect(screen.getByLabelText("Email address").props.value).toBe("ada@gmail.com");
  await fireEvent.press(screen.getByRole("button", { name: "Create account" }));
  expect(screen.getByText(/Use at least 8 characters/)).toBeTruthy();
  expect(calls.some((c) => c.key.includes("signup"))).toBe(false);
});

it("sharing shows what is ticked, and copies the words where a network takes none", async () => {
  const place = (key: string, label: string, seen: boolean) => ({
    key,
    label,
    words: `Words for ${key}`,
    link: `https://www.rolequiver.com/s/${key}`,
    compose: `https://post.example/${key}`,
    paste: true,
    seen,
    opens: 0,
  });
  server({
    "GET /api/shares": () => ({
      json: {
        locked: true,
        needed: 3,
        done: 1,
        image: "https://www.rolequiver.com/share.png",
        places: [place("whatsapp", "WhatsApp Status", true), place("linkedin", "LinkedIn", false)],
      },
    }),
  });
  const open = jest.spyOn(Linking, "openURL").mockResolvedValue(undefined);
  await show(<Share />);
  expect(await screen.findByText("Shared")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Share on WhatsApp Status" })).toBeNull();
  await fireEvent.press(screen.getByRole("button", { name: "Share on LinkedIn" }));
  expect(await screen.findByText(/Waiting for your post/)).toBeTruthy();
  await waitFor(() => expect(open).toHaveBeenCalledWith("https://post.example/linkedin"));
});

describe("sharing comes first for a new person", () => {
  const first = (over: Record<string, () => { json: unknown }> = {}) =>
    server({
      "GET /api/me": () => ({ json: { id: "u", email: "a@example.com", autoapply: true } }),
      "GET /api/billing": () => ({ json: { ...BILLING, share_locked: true } }),
      "GET /api/autoapply/dashboard": () => ({
        json: { campaign: { state: "none" }, needs_input: [], recent: [], counts: {} },
      }),
      "GET /api/shares": () => ({
        json: {
          locked: true,
          needed: 3,
          done: 0,
          image: "x",
          places: [
            {
              key: "linkedin",
              label: "LinkedIn",
              words: "Words",
              link: "https://www.rolequiver.com/s/l",
              compose: "https://post.example/l",
              paste: true,
              seen: false,
              opens: 0,
            },
          ],
        },
      }),
      ...over,
    });
  const os = Platform.OS;
  afterEach(() => {
    Platform.OS = os;
    mockParams = {};
  });

  it("setup shows where to share, and waits", async () => {
    Platform.OS = "android";
    mockParams = { step: "details" };
    first();
    await show(<Setup />);
    expect(await screen.findByRole("button", { name: "Share on LinkedIn" })).toBeTruthy();
    expect(screen.getByText("Opens as soon as step 1 is done.")).toBeTruthy();
    expect(screen.queryByText(/Step 1 of/)).toBeNull();
  });

  it("the iPhone app never asks for posts to open setup", async () => {
    Platform.OS = "ios";
    mockParams = { step: "details" };
    first();
    await show(<Setup />);
    await waitFor(() => expect(client.getQueryData(["billing"])).toBeTruthy());
    expect(screen.queryByRole("button", { name: "Share on LinkedIn" })).toBeNull();
  });
});

describe("coming back", () => {
  const ME = { id: "u", email: "ada@example.com", full_name: "Ada Okoye", has_password: true };
  const KEY = "im-last-person";

  it("asks for the password alone, and forgets them if it is someone else", async () => {
    await rememberPerson(ME as never);
    const calls = server({
      "GET /api/auth/providers": () => ({ json: { google: false } }),
      "POST /api/auth/login": () => ({ json: ME }),
    });
    await show(<SignIn />);
    expect(await screen.findByText("Welcome back, Ada")).toBeTruthy();
    expect(screen.getByText("ada@example.com")).toBeTruthy();
    expect(screen.queryByLabelText("Email address")).toBeNull();
    await fireEvent.changeText(screen.getByLabelText("Password"), "correct horse!");
    await fireEvent.press(screen.getByRole("button", { name: "Sign in" }));
    await waitFor(() => expect(calls.some((c) => c.key.includes("login"))).toBe(true));
    expect(calls.find((c) => c.key.includes("login"))!.body).toEqual({
      email: "ada@example.com",
      password: "correct horse!",
    });
    await fireEvent.press(screen.getByRole("button", { name: "Not you?" }));
    expect((await screen.findByLabelText("Email address")).props.value).toBe("");
    expect(storage.get(KEY)).toBeUndefined();
  });

  it("says how to make a password when the account has none", async () => {
    await rememberPerson({ ...ME, has_password: false } as never);
    server({ "GET /api/auth/providers": () => ({ json: { google: false } }) });
    await show(<SignIn />);
    expect(await screen.findByRole("button", { name: "Make a password" })).toBeTruthy();
    expect(screen.queryByLabelText("Password")).toBeNull();
  });

  it("signing out keeps who they are; deleting the account does not", async () => {
    server({
      "POST /api/auth/logout": () => ({ json: {} }),
      "DELETE /api/account": () => ({ json: {} }),
    });
    await rememberPerson(ME as never);
    await signOut();
    expect(storage.get(KEY)).toContain("ada@example.com");
    expect(storage.get(KEY)).not.toMatch(/tok|token/);
    await deleteAccount();
    expect(storage.get(KEY)).toBeUndefined();
  });

  it("asks a new person for everything, and can show the password", async () => {
    await forgetPerson();
    server({ "GET /api/auth/providers": () => ({ json: { google: false } }) });
    await show(<SignIn />);
    expect(await screen.findByLabelText("Email address")).toBeTruthy();
    expect(screen.getByLabelText("Password").props.secureTextEntry).toBe(true);
    await fireEvent.press(screen.getByRole("button", { name: "Show password" }));
    expect(screen.getByLabelText("Password").props.secureTextEntry).toBe(false);
  });
});

it("shows the referral code and claims the free credits", async () => {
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
  expect(screen.getByLabelText("5 of 5 friends")).toBeTruthy();
  await fireEvent.press(screen.getByRole("button", { name: "Claim 50 credits free" }));
  expect(await screen.findByText("50 credits added.")).toBeTruthy();
  expect(screen.queryByRole("button", { name: /Claim/ })).toBeNull();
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
  expect(await screen.findByText("credits")).toBeTruthy();
  expect(!!screen.queryByRole("button", { name: /^Pay / })).toBe(offered);
  Platform.OS = old;
});

it("pays in the currency and pack that were chosen, and shows the credits", async () => {
  const old = Platform.OS;
  Platform.OS = "android";
  const paid = { ...BILLING, daily_applications: 20, credits: 157, currency: "USD" };
  let b: object = { ...BILLING, currency: "NGN" };
  const calls = server({
    "GET /api/billing": () => ({ json: b }),
    "GET /api/billing/history": () => ({
      json: [
        { at: "2026-12-20T09:00:00Z", kind: "topup", amount: 1000, currency: "USD", credits: 110 },
        { at: "2026-12-19T09:00:00Z", kind: "used", amount: 0, currency: "", credits: -3 },
        { at: "2026-12-01T09:00:00Z", kind: "referral", amount: 0, currency: "NGN", credits: 50 },
      ],
    }),
    "POST /api/billing/topup": () => ({
      status: 201,
      json: { reference: "im-1", pay_url: "https://pay.example.com/1" },
    }),
    "POST /api/billing/topup/im-1/check": () => {
      b = paid;
      return { json: { status: "paid", billing: paid } };
    },
  });
  await show(<Plan />);
  expect(await screen.findByRole("button", { name: "Pay ₦5,000" })).toBeTruthy();
  await fireEvent.press(screen.getByRole("tab", { name: "$" }));
  await fireEvent.press(screen.getByRole("radio", { name: "110 credits, $10" }));
  await fireEvent.press(screen.getByRole("button", { name: "Pay $10" }));
  expect(await screen.findByText("Paid. Your credits are in.")).toBeTruthy();
  expect(calls.find((c) => c.key === "POST /api/billing/topup")!.body).toEqual({
    credits: 110,
    currency: "USD",
  });
  expect(screen.getByText("157")).toBeTruthy();
  for (const line of ["+110", "3 applications", "−3", "+50"])
    expect(screen.getByText(line)).toBeTruthy();
  Platform.OS = old;
});

it("sends an application that needs the code from an email", async () => {
  mockParams = { id: "a1" };
  let code: object | null = null;
  const calls = server({
    "GET /api/autoapply/applications/a1": () => ({
      json: {
        id: "a1",
        status: "needs_input",
        posting: { title: "Designer", company: "Acme", region: null, application_url: null },
        needs_input: [{ kind: "code", field: "code", question: "A code", reason: "" }],
        code,
        match: {},
        package: null,
        proof: null,
        skip_reason: null,
        recruiting_stage: null,
        history: [],
      },
    }),
    "POST /api/autoapply/applications/a1/send-with-code": () => {
      code = { state: "found", code: "482913", length: 6, until: null };
      return { json: {} };
    },
    "POST /api/autoapply/applications/a1/code": () => ({ json: {} }),
  });
  await show(<Application />);
  await fireEvent.press(await screen.findByRole("button", { name: "I'm here. Send it now" }));
  // the code we read is already in the box: they only send it
  expect((await screen.findByLabelText("The code from your email")).props.value).toBe("482913");
  await fireEvent.press(screen.getByRole("button", { name: "Send my application" }));
  await waitFor(() =>
    expect(calls.find((c) => c.key.endsWith("/code"))?.body).toEqual({ code: "482913" }),
  );
});

it("offers their own computer when only a check stopped our server", async () => {
  mockParams = { id: "a1" };
  const calls = server({
    "GET /api/autoapply/applications/a1": () => ({
      json: {
        id: "a1",
        status: "apply_yourself",
        can_finish_there: true,
        posting: {
          title: "Designer",
          company: "Acme",
          region: null,
          application_url: "https://jobs.example.com/1",
        },
        needs_input: [],
        match: {},
        package: {
          cv: { submitted_text: "Ada" },
          cover_text: "Dear team",
          answers: {},
          destination: { channel: "form", url: "https://jobs.example.com/1" },
        },
        proof: null,
        skip_reason: null,
        recruiting_stage: null,
        history: [],
      },
    }),
    "POST /api/autoapply/applications/a1/computer": () => ({ json: {} }),
  });
  await show(<Application />);
  await fireEvent.press(await screen.findByRole("button", { name: "Finish on my computer" }));
  await waitFor(() => expect(calls.some((c) => c.key.endsWith("/a1/computer"))).toBe(true));
});

it("takes a date from a calendar, a month, or how soon they can start", async () => {
  const ask = (key: string, question: string, over: object) => ({
    ...GAPS.questions[1],
    key,
    question,
    help: "",
    ...over,
  });
  const calls = server({
    ...HOME,
    "GET /api/autoapply/gaps": () => ({
      json: {
        ...GAPS,
        questions: [
          ask("a", "When did you graduate?", { date: "month" }),
          ask("b", "When can you start?", { date: "day", soon: true }),
          ask("c", "Until what day is your visa?", { date: "day" }),
        ],
      },
    }),
    "POST /api/autoapply/gaps": () => ({ json: { saved: 3, queued: 1, gaps: GAPS } }),
  });
  await show(<Questions />);
  const year = new Date().getFullYear();
  await fireEvent.press(await screen.findByRole("button", { name: "Earlier" }));
  await fireEvent.press(screen.getByRole("button", { name: "Jul" }));
  await fireEvent.press(screen.getByRole("button", { name: "Next" }));
  await fireEvent.press(await screen.findByRole("button", { name: "In 2 weeks" }));
  await fireEvent.press(screen.getByRole("button", { name: "Next" }));
  await fireEvent.press(await screen.findByRole("button", { name: "Later" }));
  const [first] = screen.getAllByRole("button", { name: /^15 \w+ \d{4}$/ });
  const picked = first.props.accessibilityLabel;
  await fireEvent.press(first);
  await fireEvent.press(screen.getByRole("button", { name: "Save" }));
  await waitFor(() =>
    expect(calls.find((c) => c.key === "POST /api/autoapply/gaps")?.body).toEqual({
      answers: [
        { key: "a", value: `July ${year - 1}` },
        { key: "b", value: "In 2 weeks" },
        { key: "c", value: picked },
      ],
    }),
  );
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
  // a slow phone: Next is pressed before the screen has caught up with the last choice
  notifyManager.setScheduler((cb) => setTimeout(cb, 100));
  await fireEvent.press(screen.getByRole("button", { name: "Ghana" }));
  await fireEvent.press(screen.getByRole("button", { name: "Next" }));
  await waitFor(() => expect(mockRouter.push).toHaveBeenCalledWith("/setup/preferences"));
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

it("a first search starts from what they said when they signed up", async () => {
  mockParams = { step: "role" };
  const calls = server({
    "GET /api/autoapply/profile": () => ({
      json: {
        version: 0,
        criteria: {},
        timezone: "Africa/Lagos",
        active_hours: {},
        channels: {},
        daily_application_cap: 3,
        daily_outreach_cap: 3,
      },
    }),
    "GET /api/me": () => ({
      json: {
        id: "1",
        country: "Nigeria",
        onboarding: { help: ["auto_apply"], level: "senior", arrangement: ["remote"] },
      },
    }),
    "GET /api/notes": () => ({ json: { role: "Product Manager", content: "cv" } }),
    "PUT /api/autoapply/profile": () => ({ json: {} }),
  });
  await show(<Setup />);
  // nothing to type: the role, the place and the way of working are there
  await fireEvent.press(await screen.findByRole("button", { name: "Next" }));
  await waitFor(() => expect(mockRouter.push).toHaveBeenCalledWith("/setup/preferences"));
  expect(calls.find((c) => c.key === "PUT /api/autoapply/profile")!.body).toMatchObject({
    criteria: {
      roles: [{ value: "Product Manager" }],
      locations: [{ value: "Nigeria", required: true }],
      arrangement: [{ value: "remote" }],
      seniority: [{ value: "senior", required: false }],
    },
    channels: { form: true, email: false, outreach: false },
    pick_first: true,
  });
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
      daily: [{ day: "2026-12-01", sent: 1 }],
    },
  }),
  "GET /api/autoapply/profile": () => ({ json: { pick_first: false } }),
  "GET /api/autoapply/applications": () => ({ json: { items: [JOB], next_cursor: null } }),
};

it("shows a job with its salary, and bookmarks it", async () => {
  const calls = server({
    ...HOME,
    "POST /api/autoapply/applications/j1/save": () => ({ json: {} }),
  });
  await show(<Home />);
  await fireEvent.press(await screen.findByRole("tab", { name: "All jobs" }));
  expect(await screen.findByText("Motion Designer")).toBeTruthy();
  expect(screen.getByText("$4,500 – $6,000")).toBeTruthy();
  expect(await screen.findByText("1 sent today. 2 left")).toBeTruthy();
  await fireEvent.press(screen.getByRole("button", { name: "Save Motion Designer" }));
  expect(
    await screen.findByRole("button", { name: "Remove Motion Designer from saved" }),
  ).toBeTruthy();
  expect(calls.find((c) => c.key.endsWith("/save"))!.body).toEqual({ saved: true });
});

it.each([
  ["android", "Get credits", /40 waiting. More tomorrow, or now with credits/],
  ["ios", "Invite friends", /or now when friends join/], // never a payment on an iPhone
] as const)("offers more once today's are used (%s)", async (os, name, line) => {
  const old = Platform.OS;
  Platform.OS = os;
  server({
    ...HOME,
    "GET /api/billing": () => ({ json: { ...BILLING, payments_enabled: true } }),
    "GET /api/autoapply/dashboard": () => ({
      json: {
        campaign: { state: "active" },
        needs_input: [],
        usage: { applications_used: 3, applications_cap: 3 },
        used_up: "tomorrow",
        queue: 40,
      },
    }),
  });
  await show(<Home />);
  expect(await screen.findByRole("button", { name })).toBeTruthy();
  expect(await screen.findByText(line)).toBeTruthy();
  Platform.OS = old;
});

const GAPS = {
  questions: [
    {
      key: "a",
      question: "Do you have a driving licence?",
      help: "",
      control: "yesno",
      options: [],
      jobs: 20,
      unlocks: 12,
      companies: ["Acme"],
    },
    {
      key: "b",
      question: "What is your notice period?",
      help: "For example: two weeks, or right away.",
      control: "text",
      options: [],
      jobs: 30,
      unlocks: 37,
      companies: ["Acme"],
    },
  ],
  unlocks: 37,
  waiting: 40,
  more: 0,
};

it("shows one card for the questions that stop jobs, and answers them in one go", async () => {
  const calls = server({
    ...HOME,
    "GET /api/autoapply/gaps": () => ({ json: GAPS }),
    "POST /api/autoapply/gaps": () => ({ json: { saved: 2, queued: 37, gaps: GAPS } }),
  });
  const home = await show(<Home />);
  await fireEvent.press(await screen.findByText("Answer 2 questions, unlock 37 jobs"));
  expect(mockRouter.push).toHaveBeenCalledWith("/questions");
  await home.unmount();

  await show(<Questions />);
  await fireEvent.press(await screen.findByRole("button", { name: "Yes" }));
  await fireEvent.changeText(await screen.findByLabelText("Your answer"), "Two weeks");
  await fireEvent.press(screen.getByRole("button", { name: "Save" }));
  expect(await screen.findByText("37 jobs unlocked")).toBeTruthy();
  const sent = calls.filter((c) => c.key === "POST /api/autoapply/gaps");
  expect(sent.map((c) => c.body)).toEqual([
    {
      answers: [
        { key: "a", value: "Yes" },
        { key: "b", value: "Two weeks" },
      ],
    },
  ]);
});

it("shows a question whole: the job, the note, every choice, and picks several", async () => {
  const more = {
    key: "m",
    question: "What matters most to you?",
    help: "",
    control: "choice",
    options: ["Growth", "Pay", "Remote"],
    note: "Select your top 2.",
    multi: true,
    pick_min: 2,
    pick_max: 2,
    jobs: 1,
    unlocks: 1,
    companies: ["Motive"],
    asked_by: [
      { application_id: "x", posting: { title: "Designer", company: "Motive", region: "Lagos" } },
    ],
    about: "You will look after our maps.",
  };
  const sql = {
    ...GAPS.questions[0],
    question: "Do you write SQL yourself? Please elaborate.",
    details: true,
  };
  const calls = server({
    "GET /api/autoapply/gaps": () => ({ json: { ...GAPS, questions: [more, sql] } }),
    "POST /api/autoapply/gaps": () => ({ json: { saved: 2, queued: 1, gaps: GAPS } }),
  });
  await show(<Questions />);
  expect(await screen.findByText("1 of 2 · Designer at Motive · Lagos")).toBeTruthy();
  expect(screen.getByText("Select your top 2.")).toBeTruthy();
  await fireEvent.press(screen.getByRole("button", { name: "About this job" }));
  expect(screen.getByText("You will look after our maps.")).toBeTruthy();
  await fireEvent.press(screen.getByRole("checkbox", { name: "Pay" }));
  expect(screen.getByRole("button", { name: "Next" })).toBeDisabled();
  await fireEvent.press(screen.getByRole("checkbox", { name: "Remote" }));
  expect(screen.getByRole("checkbox", { name: "Growth" })).toBeDisabled();
  await fireEvent.press(screen.getByRole("button", { name: "Next" }));
  await fireEvent.press(await screen.findByRole("button", { name: "Yes" }));
  await fireEvent.changeText(screen.getByLabelText("Say a little more"), "Every day");
  await fireEvent.press(screen.getByRole("button", { name: "Save" }));
  await waitFor(() =>
    expect(calls.find((c) => c.key === "POST /api/autoapply/gaps")?.body).toEqual({
      answers: [
        { key: "m", value: "Pay;Remote" },
        { key: "a", value: "Yes. Every day" },
      ],
    }),
  );
});

it("keeps the answers of someone who leaves half way", async () => {
  const calls = server({
    "GET /api/autoapply/gaps": () => ({ json: GAPS }),
    "POST /api/autoapply/gaps": () => ({ json: { saved: 1, queued: 0, gaps: GAPS } }),
  });
  const page = await show(<Questions />);
  await fireEvent.press(await screen.findByRole("button", { name: "No" }));
  await page.unmount();
  await waitFor(() =>
    expect(calls.find((c) => c.key === "POST /api/autoapply/gaps")?.body).toEqual({
      answers: [{ key: "a", value: "No" }],
    }),
  );
});

it("puts the bookmark back when the server says no", async () => {
  server({ ...HOME, "POST /api/autoapply/applications/j1/save": () => ({ status: 500 }) });
  await show(<Home />);
  await fireEvent.press(await screen.findByRole("tab", { name: "All jobs" }));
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

const match = (id: string, title: string) => ({
  ...JOB,
  id,
  status: "eligible",
  picked: false,
  fits: ["role", "location"],
  posting: { ...JOB.posting, title },
});

it("swiping: right applies, left passes, and the last one can be taken back", async () => {
  let items = [match("m1", "First job"), match("m2", "Second job")];
  const calls = server({
    ...HOME,
    "GET /api/autoapply/profile": () => ({ json: { pick_first: true } }),
    "GET /api/autoapply/deck": () => ({ json: { items, total: items.length } }),
    "POST /api/autoapply/applications/m1/choose": ({ body }) => {
      const undo = (body as { choice: string }).choice === "undo";
      items = [...(undo ? [match("m1", "First job")] : []), match("m2", "Second job")];
      return { json: {} };
    },
    "POST /api/autoapply/applications/m2/choose": () => {
      items = items.filter((x) => x.id !== "m2");
      return { json: {} };
    },
  });
  const sent = () => calls.filter((c) => c.key.endsWith("/choose")).map((c) => c.body);
  await show(<Home />);
  await fireEvent.press(await screen.findByRole("tab", { name: /^For you/ }));
  const card = await screen.findByRole("button", { name: /First job at/ });
  expect(screen.getAllByText("Fits your role and place").length).toBeGreaterThan(0);
  expect(await screen.findByRole("tab", { name: "For you · 2" })).toBeTruthy();
  // the same as swiping right, for someone using a screen reader
  await fireEvent(card, "accessibilityAction", { nativeEvent: { actionName: "apply" } });
  expect(await screen.findByRole("button", { name: /Second job at/ })).toBeTruthy();
  await waitFor(() => expect(sent()).toEqual([{ choice: "apply" }]));
  await fireEvent.press(screen.getByRole("button", { name: "Undo applying to First job" }));
  expect(await screen.findByRole("button", { name: /First job at/ })).toBeTruthy();
  await fireEvent.press(screen.getByRole("button", { name: "Pass" }));
  await screen.findByRole("button", { name: /Second job at/ });
  await fireEvent.press(screen.getByRole("button", { name: "Pass" }));
  await waitFor(() =>
    expect(sent().map((b) => (b as { choice: string }).choice)).toEqual([
      "apply",
      "undo",
      "pass",
      "pass",
    ]),
  );
});

it("saves the job on top without answering it", async () => {
  const calls = server({
    ...HOME,
    "GET /api/autoapply/profile": () => ({ json: { pick_first: true } }),
    "GET /api/autoapply/deck": () => ({ json: { items: [match("m1", "First job")], total: 1 } }),
    "POST /api/autoapply/applications/m1/save": () => ({ json: {} }),
  });
  await show(<Home />);
  await fireEvent.press(await screen.findByRole("tab", { name: /^For you/ }));
  await fireEvent.press(await screen.findByRole("button", { name: "Save this job" }));
  expect(await screen.findByRole("button", { name: "Remove from saved" })).toBeTruthy();
  expect(calls.find((c) => c.key.endsWith("/m1/save"))?.body).toEqual({ saved: true });
  expect(screen.getByRole("button", { name: /First job at/ })).toBeTruthy();
});

it("filters change nothing until they are applied, then narrow the jobs", async () => {
  const calls = server({
    ...HOME,
    "GET /api/autoapply/applications?arrangement=remote%2Chybrid&seniority=senior": () => ({
      json: { items: [JOB], next_cursor: null },
    }),
  });
  await show(<Filter />);
  for (const name of ["Remote", "Hybrid", "Senior"])
    await fireEvent.press(await screen.findByRole("button", { name }));
  expect(client.getQueryData(["filters"])).toMatchObject({ arrangement: "" });
  await fireEvent.press(screen.getByRole("button", { name: "Show jobs" }));
  expect(mockRouter.back).toHaveBeenCalled();
  await screen.unmount();
  await show(<Home />);
  await fireEvent.press(await screen.findByRole("tab", { name: "All jobs" }));
  expect(await screen.findByText("Motion Designer")).toBeTruthy();
  expect(calls.some((c) => c.key.includes("arrangement=remote%2Chybrid&seniority=senior"))).toBe(
    true,
  );
  expect(screen.getByRole("button", { name: "Filters, 3 on" })).toBeTruthy();
});

it("asks a new person the welcome questions, only the ones for the help they want", async () => {
  const me = { id: "1", email: "a@b.c", full_name: "Ada Okoye", autoapply: true, onboarded: false };
  const calls = server({
    "GET /api/me": () => ({ json: me }),
    "PUT /api/onboarding": () => ({ json: { ...me, onboarded: true } }),
  });
  client.setQueryData(["me"], me);
  await show(<Welcome />);
  const next = () => fireEvent.press(screen.getByRole("button", { name: "Continue" }));
  await next(); // nothing chosen yet: stays
  await fireEvent.press(screen.getByRole("radio", { name: /A new job/ }));
  await next();
  await fireEvent.changeText(screen.getByLabelText(/What role/), "Designer");
  await fireEvent.press(screen.getByRole("radio", { name: /Senior/ }));
  await next();
  expect(
    screen.getByRole("checkbox", { name: /apply to jobs/ }).props.accessibilityState.checked,
  ).toBe(true);
  await next();
  await fireEvent.press(screen.getByRole("radio", { name: /Right now/ }));
  await next();
  await fireEvent.press(screen.getByRole("checkbox", { name: /Remote/ }));
  await next();
  expect(await screen.findByText(/Nice to meet you, Ada/)).toBeTruthy();
  expect(calls.find((c) => c.key === "PUT /api/onboarding")!.body).toMatchObject({
    skipped: false,
    goal: "new_job",
    level: "senior",
    role: "Designer",
    help: ["auto_apply"],
    search: "now",
    arrangement: ["remote"],
  });
  await fireEvent.press(screen.getByRole("button", { name: "Set up my job search" }));
  expect(mockRouter.push).toHaveBeenCalledWith("/setup/details");
});

it("deletes the account only after a clear yes, and leaves nothing on the phone", async () => {
  const old = Platform.OS;
  Platform.OS = "android";
  let answer = { status: 500 } as { status: number; json?: unknown };
  const calls = server({
    "GET /api/billing": () => ({ json: { ...BILLING, credits: 9 } }),
    "DELETE /api/account": () => answer,
  });
  client.setQueryData(["me"], { id: "1" });
  const deleted = () => calls.filter((c) => c.key.startsWith("DELETE")).length;
  const sure = async () => {
    await fireEvent.press(screen.getByRole("button", { name: "Delete my account" }));
    await fireEvent.press(screen.getByRole("button", { name: "Delete" }));
  };
  await show(<DeleteAccount />);
  expect(await screen.findByText("You will lose 9 credits.")).toBeTruthy();
  await fireEvent.press(screen.getByRole("button", { name: "Delete my account" }));
  await fireEvent.press(screen.getByRole("button", { name: "Cancel" }));
  expect(deleted()).toBe(0);
  await sure(); // the server fails: still signed in, and told so
  expect(await screen.findByText(/Something went wrong/)).toBeTruthy();
  expect(storage.has("im-session-token")).toBe(true);
  answer = { status: 202, json: { status: "accepted" } };
  await sure();
  await waitFor(() => expect(client.getQueryData(["me"])).toBeNull());
  expect(storage.has("im-session-token")).toBe(false);
  expect(storage.has("im-recent-searches")).toBe(false);
  expect(deleted()).toBe(2);
  Platform.OS = old;
});

it("applying by email needs a connected address and a written email", async () => {
  mockParams = { step: "schedule" };
  let connected = false;
  let ready = false;
  const calls = server({
    "GET /api/autoapply/profile": () => ({
      json: {
        version: 3,
        criteria: {},
        timezone: "Africa/Lagos",
        active_hours: {},
        channels: { form: true, email: false, outreach: false },
        daily_application_cap: 5,
        daily_outreach_cap: 3,
      },
    }),
    "GET /api/me": () => ({ json: { id: "1" } }),
    "GET /api/notes": () => ({ json: { role: "", content: "cv" } }),
    "GET /api/billing": () => ({ json: BILLING }),
    "GET /api/autoapply/mailbox": () => ({ json: { connected, status: "none" } }),
    "GET /api/autoapply/email": () => ({ json: { ready } }),
    "PUT /api/autoapply/profile": () => ({ json: {} }),
  });
  await show(<Setup />);
  const next = () => screen.getByRole("button", { name: "Next" }).props.accessibilityState.disabled;
  await fireEvent(await screen.findByLabelText("By email, from your address"), "valueChange", true);
  await fireEvent.press(await screen.findByRole("button", { name: "Connect your email" }));
  expect(mockRouter.push).toHaveBeenCalledWith("/email");
  expect(next()).toBe(true);
  connected = true;
  await act(() => client.invalidateQueries({ queryKey: ["aa"] }));
  await fireEvent.press(await screen.findByRole("button", { name: "Write your email" }));
  expect(mockRouter.push).toHaveBeenCalledWith("/application-email");
  expect(next()).toBe(true);
  ready = true;
  await act(() => client.invalidateQueries({ queryKey: ["aa"] }));
  expect(await screen.findByRole("button", { name: "Change your email" })).toBeTruthy();

  await fireEvent(screen.getByLabelText("A note to the hiring contact"), "valueChange", true);
  await fireEvent.press(await screen.findByRole("button", { name: "Notes a day: less" }));
  await fireEvent.press(screen.getByRole("button", { name: /Time zone/ }));
  await fireEvent.changeText(screen.getByLabelText("City or country"), "ghana");
  await fireEvent.press(screen.getByRole("button", { name: /Accra/ }));
  await fireEvent.press(screen.getByRole("button", { name: "Next" }));
  await waitFor(() => expect(mockRouter.push).toHaveBeenCalledWith("/setup/answers"));
  expect(calls.find((c) => c.key.startsWith("PUT"))!.body).toMatchObject({
    timezone: "Africa/Accra",
    channels: { form: true, email: true, outreach: true },
    daily_outreach_cap: 2,
  });
});

it("writes the email jobs ask for, starting from an example", async () => {
  const calls = server({
    "GET /api/autoapply/email": () => ({
      json: {
        subject: "",
        body: "",
        variables: { phone: "+234 801" },
        ready: false,
        starter: { subject: "Application: {{job_title}}", body: "Hello {{company}}" },
        job_builtin: { job_title: "" },
      },
    }),
    "POST /api/autoapply/email/preview": () => ({
      json: { subject: "Application: Designer", body: "Hello Acme", missing: [] },
    }),
    "PUT /api/autoapply/email": () => ({ json: {} }),
  });
  await show(<ApplicationEmail />);
  await fireEvent.press(await screen.findByRole("button", { name: "Start from an example" }));
  await fireEvent.press(screen.getByRole("button", { name: "Preview" }));
  expect(await screen.findByText("Application: Designer")).toBeTruthy();
  await fireEvent.press(screen.getByRole("button", { name: "Save" }));
  await waitFor(() => expect(mockRouter.back).toHaveBeenCalled());
  expect(calls.find((c) => c.key.startsWith("PUT"))!.body).toEqual({
    subject: "Application: {{job_title}}",
    body: "Hello {{company}}",
    variables: { phone: "+234 801" },
  });
});

it("a mistyped current password is said so, and does not sign the person out", async () => {
  let right = false;
  const me = { id: "1", has_password: true };
  const calls = server({
    "GET /api/me": () => ({ json: me }),
    "PUT /api/account/password": () =>
      right
        ? { json: me, headers: { "x-session-token": "fresh" } }
        : { status: 401, json: { error: { code: "wrong_password", message: "Not right." } } },
  });
  client.setQueryData(["me"], me);
  await show(<Password />);
  const press = () => fireEvent.press(screen.getByRole("button", { name: "Change password" }));
  await fireEvent.changeText(screen.getByLabelText("Current password"), "old one!");
  await fireEvent.changeText(screen.getByLabelText("New password"), "longenough");
  await press(); // no symbol yet
  expect(calls.some((c) => c.key.startsWith("PUT"))).toBe(false);
  await fireEvent.changeText(screen.getByLabelText("New password"), "longenough!");
  await press();
  expect(await screen.findByText("Not right.")).toBeTruthy();
  expect(storage.get("im-session-token")).toBe("tok");
  right = true;
  await press();
  expect(await screen.findByText("Saved.")).toBeTruthy();
  expect(storage.get("im-session-token")).toBe("fresh"); // the other sign-ins, this old one too, ended
  expect(calls.filter((c) => c.key.startsWith("PUT")).at(-1)!.body).toEqual({
    current_password: "old one!",
    new_password: "longenough!",
  });
});

const TICKET = {
  id: "t1",
  subject: "Wallet",
  category: "billing",
  status: "answered",
  unread: true,
  created_at: "2026-12-20T09:00:00Z",
  updated_at: "2026-12-21T09:00:00Z",
  last_message: "It is there now.",
};

it("writes to support", async () => {
  const calls = server({
    "GET /api/support/tickets": () => ({ json: { items: [TICKET] } }),
    "POST /api/support/tickets": () => ({ status: 201, json: { ...TICKET, messages: [] } }),
  });
  await show(<Support />);
  expect(await screen.findByRole("button", { name: "Wallet, new reply" })).toBeTruthy();
  expect(screen.getByText("We replied")).toBeTruthy();
  await screen.unmount();
  await show(<NewMessage />);
  await fireEvent.press(screen.getByRole("button", { name: "Billing" }));
  await fireEvent.changeText(screen.getByLabelText("Subject"), "Wallet");
  await fireEvent.changeText(screen.getByLabelText("Message"), "Where is my top-up?");
  await fireEvent.press(screen.getByRole("button", { name: "Send" }));
  await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledWith("/support/t1"));
  expect(calls.find((c) => c.key.startsWith("POST"))!.body).toMatchObject({
    subject: "Wallet",
    category: "billing",
    body: "Where is my top-up?",
  });
});

it("answers in a support conversation, and keeps the words when sending fails", async () => {
  mockParams = { id: "t1" };
  let up = false;
  const said = [
    { id: "m1", kind: "user", author: "You", body: "Where is it?", created_at: TICKET.created_at },
    {
      id: "m2",
      kind: "staff",
      author: "Support team",
      body: "Here.",
      created_at: TICKET.updated_at,
    },
  ];
  const detail = () => ({ json: { ...TICKET, messages: said } });
  const calls = server({
    "GET /api/support/tickets/t1": detail,
    "POST /api/support/tickets/t1/messages": ({ body }) => {
      if (!up) return { status: 500 };
      said.push({ ...said[0], id: "m3", body: (body as { body: string }).body });
      return detail();
    },
    "POST /api/support/tickets/t1/resolve": detail,
  });
  await show(<Ticket />);
  expect(await screen.findByText("Here.")).toBeTruthy();
  const box = screen.getByLabelText("Write a message");
  await fireEvent.changeText(box, "Thank you");
  await fireEvent.press(screen.getByRole("button", { name: "Send" }));
  expect(await screen.findByText(/Something went wrong/)).toBeTruthy();
  expect(box.props.value).toBe("Thank you");
  up = true;
  await fireEvent.press(screen.getByRole("button", { name: "Send" }));
  expect(await screen.findByText("Thank you")).toBeTruthy();
  await waitFor(() => expect(screen.getByLabelText("Write a message").props.value).toBe(""));
  await fireEvent.press(screen.getByRole("button", { name: "This is sorted out" }));
  await waitFor(() => expect(calls.some((c) => c.key.endsWith("/resolve"))).toBe(true));
});

it("on iPhone, what sits at the bottom of a screen rises with the keyboard", async () => {
  expect(Platform.OS).toBe("ios");
  let move: (e: object) => void = () => {};
  jest.spyOn(Keyboard, "scheduleLayoutAnimation").mockImplementation(() => {});
  const listen = jest.spyOn(Keyboard, "addListener").mockImplementation((_, fn) => {
    move = fn as never;
    return { remove: () => {} } as never;
  });
  await show(
    <Screen footer={<View testID="foot" />}>
      <Text>Hello</Text>
    </Screen>,
  );
  const gap = () =>
    StyleSheet.flatten(screen.getByTestId("foot").parent!.props.style).paddingBottom as number;
  const rest = gap();
  await act(async () => move({ endCoordinates: { screenY: 0 } }));
  expect(gap()).toBeGreaterThan(rest + 100);
  await act(async () => move({ endCoordinates: { screenY: 100_000 } }));
  expect(gap()).toBe(rest);
  listen.mockRestore();
});

describe("reach a founder", () => {
  const draft = {
    id: "d1",
    startup: "Acme",
    website: "https://acme.io",
    one_liner: "Payments for marketplaces",
    country: null,
    opening: "Product Manager",
    opening_url: null,
    why: [],
    to: "Grace Hopper, CEO",
    subject: "Product Manager for Acme",
    body: "Hi Grace",
    status: "drafted",
    reason: null,
  };
  const now = {
    has_cv: true,
    role: "Product Manager",
    mailbox: "ada@example.com",
    draft: null,
    next_at: null,
    drafts_left: 5,
    sent: [],
  };

  it("writes a message, and sends the person's own wording", async () => {
    const calls = server({
      "GET /api/intro": () => ({ json: now }),
      "POST /api/intro/draft": () => ({ json: { ...now, draft } }),
      "POST /api/intro/d1/send": () => ({
        json: { ...now, next_at: "2026-12-31T09:00:00Z" },
      }),
    });
    await show(<Founder />);
    await fireEvent.press(await screen.findByText("Write my message"));
    await screen.findByText("To Grace Hopper, CEO");
    await fireEvent.changeText(screen.getByLabelText("Message"), "Mine");
    await fireEvent.press(screen.getByText("Send"));
    await screen.findByText(/next one opens/);
    expect(calls.find((c) => c.key === "POST /api/intro/d1/send")?.body).toEqual({
      subject: draft.subject,
      body: "Mine",
    });
  });

  it("saves the wording before going to connect an email", async () => {
    const calls = server({
      "GET /api/intro": () => ({ json: { ...now, mailbox: null, draft } }),
      "PUT /api/intro/d1": () => ({ json: { ...now, mailbox: null, draft } }),
    });
    await show(<Founder />);
    await fireEvent.press(await screen.findByText("Connect your email to send"));
    await waitFor(() => expect(mockRouter.push).toHaveBeenCalledWith("/email"));
    expect(calls.some((c) => c.key === "PUT /api/intro/d1")).toBe(true);
  });

  it("says so when it is not open", async () => {
    server({
      "GET /api/intro": () => ({
        status: 403,
        json: { error: { code: "intro_not_open", message: "x" } },
      }),
    });
    await show(<Founder />);
    await screen.findByText(/not open yet/);
  });
});

describe("the bell", () => {
  const BUSY = {
    ...HOME,
    "GET /api/support/unread": () => ({ json: { count: 1 } }),
    "GET /api/autoapply/dashboard": () => ({
      json: {
        campaign: { state: "active" },
        open_invites: [],
        startups: { waiting: 2 },
        needs_input: [1, 2, 3].map((n) => ({
          ...JOB,
          id: `q${n}`,
          needs_input: [{ question: `Question ${n}?` }],
        })),
      },
    }),
  };

  it("opens a popup, takes the person to one thing, and closes behind them", async () => {
    server(BUSY);
    await show(<Bell />);
    await fireEvent.press(await screen.findByLabelText("Notifications, 5 waiting"));
    expect(await screen.findByText("Question 1?")).toBeTruthy();
    expect(screen.queryByText("New reply from our team")).toBeNull(); // the fifth is under View all
    await fireEvent.press(screen.getByText("2 startups to review"));
    expect(mockRouter.push).toHaveBeenCalledWith("/startups");
    await waitFor(() => expect(screen.queryByText("Question 1?")).toBeNull());
  });

  it("puts an application that waits for the person first, and opens it", async () => {
    server({
      ...BUSY,
      "GET /api/autoapply/dashboard": () => ({
        json: {
          campaign: { state: "active" },
          open_invites: [],
          needs_input: [],
          checks: [{ ...JOB, id: "k1" }],
        },
      }),
    });
    await show(<Bell />);
    await fireEvent.press(await screen.findByLabelText("Notifications, 2 waiting"));
    await fireEvent.press(await screen.findByText("An application needs you for a moment"));
    expect(mockRouter.push).toHaveBeenCalledWith("/application/k1");
  });

  it("shows everything behind View all", async () => {
    server(BUSY);
    await show(<Bell />);
    await fireEvent.press(await screen.findByLabelText("Notifications, 5 waiting"));
    await fireEvent.press(await screen.findByText("View all 5"));
    expect(mockRouter.push).toHaveBeenCalledWith("/notifications");
    await show(<Notifications />);
    expect(await screen.findByText("New reply from our team")).toBeTruthy();
  });
});

it("has startups in the tabs, and no notifications tab", async () => {
  const go = jest.fn();
  await show(<TabBar routes={["index", "startups", "jobs", "account"]} active="index" go={go} />);
  for (const name of ["Home", "Startups", "Auto-Apply", "Profile"])
    expect(screen.getByLabelText(name)).toBeTruthy();
  expect(screen.queryByLabelText(/Needs you|Saved/)).toBeNull();
  await fireEvent.press(screen.getByLabelText("Startups"));
  expect(go).toHaveBeenCalledWith("startups");
});

it("needs the answers most forms ask before setup goes on, and says which", async () => {
  mockParams = { step: "answers" };
  const calls = server({
    "GET /api/me": () => ({ json: { id: "1" } }),
    "GET /api/notes": () => ({ json: { role: "", content: "cv" } }),
    "GET /api/billing": () => ({ json: BILLING }),
    "GET /api/autoapply/profile": () => ({
      json: {
        criteria: {},
        timezone: "UTC",
        channels: { form: true, email: false, outreach: false },
        active_hours: {},
        daily_application_cap: 20,
        daily_outreach_cap: 5,
      },
    }),
    "GET /api/autoapply/answers": () => ({ json: [] }),
    "GET /api/autoapply/dashboard": () => ({
      json: { campaign: { state: "none" }, missing_answers: ["work_countries"] },
    }),
    "PUT /api/autoapply/answers/work_countries": () => ({ json: {} }),
  });
  await show(<Setup />);
  const box = await screen.findByLabelText(
    "Which countries can you work in without a visa? (Needed)",
  );
  expect(screen.queryByLabelText(/phone number/)).toBeNull(); // the CV has it
  const next = () => screen.getByRole("button", { name: "Next" });
  expect(next().props.accessibilityState.disabled).toBe(true);
  await fireEvent.changeText(box, "Nigeria");
  await fireEvent.press(next());
  await waitFor(() =>
    expect(calls.find((c) => c.key.endsWith("/work_countries"))?.body).toMatchObject({
      value: "Nigeria",
    }),
  );
});

describe("quick checks", () => {
  const job = (over = {}) => ({
    id: "a1",
    status: "apply_yourself",
    quick_check: true,
    posting: {
      title: "Designer",
      company: "Acme",
      region: null,
      application_url: "https://x.co/1",
    },
    needs_input: [],
    ...over,
  });
  // the pretend server has no pictures: this is the one the phone is shown
  const picture = () =>
    jest
      .spyOn(require("@/lib/api"), "livePicture")
      .mockResolvedValue({ uri: "data:image/jpeg;base64,AA==", at: 77 });

  it("fills in the form, takes the tap on the picture, and says it was sent", async () => {
    let state: object = { status: "sending", quick_check: false, code: { state: "opening" } };
    picture();
    const calls = server({
      "GET /api/autoapply/quick-checks": () => ({ json: { items: [job()], blocked: null } }),
      "GET /api/autoapply/applications/a1": () => ({ json: job(state) }),
      "POST /api/autoapply/applications/a1/send-with-code": () => {
        state = {
          status: "sending",
          quick_check: false,
          code: { state: "opening" },
          check_until: "2099-01-01T00:00:00Z",
        };
        return { json: job(state) };
      },
      "POST /api/autoapply/applications/a1/tap": () => {
        state = { status: "submitted", quick_check: false, code: null, check_until: null };
        return { json: { status: "ok" } };
      },
    });
    await show(<Checks />);
    await fireEvent.press(await screen.findByRole("button", { name: "Start" }));
    const check = await screen.findByLabelText(/The check on Acme's page/);
    await fireEvent(check, "layout", { nativeEvent: { layout: { width: 200, height: 100 } } });
    await fireEvent.press(check, { nativeEvent: { locationX: 50, locationY: 75 } });
    await waitFor(() =>
      expect(calls.find((c) => c.key.endsWith("/a1/tap"))?.body).toEqual({
        x: 0.25,
        y: 0.75,
        at: 77,
      }),
    );
    expect(await screen.findByText("Sent", {}, { timeout: 4000 })).toBeTruthy();
  });

  it("offers another try when the check was not passed", async () => {
    server({
      "GET /api/autoapply/quick-checks": () => ({ json: { items: [job()], blocked: null } }),
      "GET /api/autoapply/applications/a1": () => ({ json: job({ code: null }) }),
      "POST /api/autoapply/applications/a1/send-with-code": () => ({ json: job() }),
    });
    picture();
    await show(<Checks />);
    await fireEvent.press(await screen.findByRole("button", { name: "Start" }));
    expect(await screen.findByRole("button", { name: "Try again" })).toBeTruthy();
  });

  it("can be started when today is full, and says it counts as tomorrow's", async () => {
    server({
      "GET /api/autoapply/quick-checks": () => ({
        json: { items: [job()], blocked: null, uses_tomorrow: true },
      }),
    });
    await show(<Checks />);
    expect(await screen.findByText(/count as tomorrow's/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Start" })).toBeTruthy();
  });

  it("lists what only their own browser can send", async () => {
    server({
      "GET /api/autoapply/quick-checks": () => ({ json: { items: [], by_hand: [job()] } }),
    });
    await show(<Checks />);
    expect(await screen.findByText("Send these yourself")).toBeTruthy();
    expect(screen.getByRole("button", { name: /^Open / })).toBeTruthy();
    expect(screen.queryByText("Nothing is waiting for a check.")).toBeNull();
  });

  it("says why none can start today", async () => {
    server({
      "GET /api/autoapply/quick-checks": () => ({
        json: { items: [job()], blocked: "Today's applications are used." },
      }),
    });
    await show(<Checks />);
    await screen.findByText("Today's applications are used.");
    expect(screen.queryByRole("button", { name: "Start" })).toBeNull();
  });
});
