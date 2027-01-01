import { vi } from "vitest";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { App } from "../../app/App";
import { PLAN } from "../onboarding/content";
import { firstName } from "./DashboardPage";
import {
  BILLING,
  ME,
  mockApi,
  renderApp,
  stubSupportedBrowser,
} from "../../test-utils";

beforeEach(() => stubSupportedBrowser());
afterEach(() => vi.restoreAllMocks());

const base = (over: Record<string, () => object> = {}) => ({
  "GET /api/me": () => ({ json: ME }),
  "GET /api/notes": () => ({
    json: { role: "PM", content: "Led a launch.", updated_at: "x" },
  }),
  "GET /api/companies": () => ({ json: [] }),
  "GET /api/sessions": () => ({ json: { items: [], next_cursor: null } }),
  ...over,
});

const posting = (over: object = {}) => ({
  id: "p1",
  company: "Acme",
  title: "Product Manager",
  region: "Lagos",
  arrangement: null,
  application_url: "https://jobs.example/pm",
  source: "x",
  ...over,
});
const application = (over: object = {}) => ({
  id: "a1",
  status: "submitted",
  channel: "form",
  score: 1,
  needs_input: [],
  skip_reason: null,
  recruiting_stage: null,
  created_at: "2026-11-18T09:00:00Z",
  updated_at: "2026-11-18T09:00:00Z",
  posting: posting(),
  ...over,
});
const dash = (over: object = {}) => ({
  demo: false,
  state: "running",
  primary: { kind: "preferences", label: "x", href: "/auto-apply" },
  campaign: { state: "active", day: 2, days_total: 30 },
  paused: false,
  mailbox: { connected: true, address: "a@example.com", status: "connected" },
  counts: {},
  channels: {},
  needs_input: [],
  open_invites: [],
  next_interview: null,
  review_count: 0,
  sources: [],
  startup_recent: [],
  usage: null,
  last_run: null,
  recent: [],
  replies: [],
  ...over,
});
const withApply = (d: object, over: Record<string, () => object> = {}) =>
  mockApi(
    base({
      "GET /api/me": () => ({ json: { ...ME, autoapply: true } }),
      "GET /api/autoapply/dashboard": () => ({ json: d }),
      "GET /api/billing": () => ({ json: { ...BILLING, credits: 35 } }),
      "GET /api/autoapply/mailbox": () => ({ json: { connected: true } }),
      "GET /api/autoapply/profile": () => ({ json: { pick_first: false } }),
      ...over,
    }),
  );

describe("DashboardPage (FR-33)", () => {
  it("leads with the day's count, and the numbers open the matching list", async () => {
    withApply(
      dash({
        usage: {
          applications_used: 2,
          applications_cap: 20,
          outreach_used: 0,
          outreach_cap: 0,
        },
        // two were pressed today, and neither is known to have arrived
        daily: [{ day: "2026-12-01", sent: 0 }],
        counts: {
          submitted: 6,
          sent_email: 1,
          confirmation_pending: 2,
          queued: 3,
          apply_yourself: 4,
        },
        queue: 3,
        to_choose: 4,
      }),
    );
    renderApp(<App />, "/dashboard");
    expect(await screen.findByText("0 sent today. 18 left")).toBeVisible();
    const numbers = within(
      screen.getByRole("navigation", { name: "Your numbers" }),
    );
    await numbers.findByText("Credits");
    for (const [name, href] of [
      [/^Sent\s*7$/, "/auto-apply/applications?show=sent"],
      [/^Checking it arrived\s*2$/, "/auto-apply/applications?show=checking"],
      [/^In queue\s*3$/, "/auto-apply/applications?show=queue"],
      [/^Available\s*4$/, "/dashboard?view=new"],
      [/^Credits\s*35$/, "/plans"],
    ] as const)
      expect(numbers.getByRole("link", { name })).toHaveAttribute("href", href);
    // nothing went out in these two weeks: no empty chart
    expect(
      screen.queryByRole("region", { name: /Sent in the last/ }),
    ).toBeNull();
    // nobody has answered: no empty box
    expect(screen.queryByRole("region", { name: "Replies" })).toBeNull();
    // one search box on the page, and it looks through jobs
    expect(screen.getAllByRole("searchbox")).toHaveLength(1);
  });

  it("shows today beside the last two weeks, day by day", async () => {
    withApply(
      dash({
        usage: {
          applications_used: 2,
          applications_cap: 20,
          outreach_used: 0,
          outreach_cap: 0,
        },
        daily: Array.from({ length: 14 }, (_, i) => ({
          day: `2026-12-${15 + i}`,
          sent: i === 13 ? 2 : i % 5,
        })),
      }),
    );
    renderApp(<App />, "/dashboard");
    const today = within(
      await screen.findByRole("region", { name: "Auto-Apply is on" }),
    );
    expect(today.getByText("of 20 today")).toBeInTheDocument();
    expect(today.getByRole("link", { name: "Watch live" })).toHaveAttribute(
      "href",
      "/auto-apply/run",
    );
    const table = within(
      screen.getByRole("table", { name: "Applications sent each day" }),
    );
    expect(table.getByRole("row", { name: "Dec 28 2" })).toBeInTheDocument();
    expect(table.getAllByRole("row")).toHaveLength(14);
  });

  it("asks a new person to share before the free applications start", async () => {
    withApply(
      dash({
        usage: {
          applications_used: 0,
          applications_cap: 0,
          outreach_used: 0,
          outreach_cap: 0,
        },
      }),
      {
        "GET /api/billing": () => ({
          json: { ...BILLING, share_locked: true },
        }),
      },
    );
    renderApp(<App />, "/dashboard");
    const start = within(
      await screen.findByRole("region", { name: "Start here" }),
    );
    expect(start.getByText(/One step left/)).toBeInTheDocument();
    // said once, not again further down
    expect(screen.queryByRole("link", { name: "Unlock" })).toBeNull();
    expect(
      screen.queryByRole("link", { name: "Unlock your free applications" }),
    ).toBeNull();
    expect(screen.queryByText(/No free applications left/)).toBeNull();
  });

  it.each([
    ["Led a launch.", "Set up my search", "/auto-apply/setup"],
    ["", "Add your CV", "/settings/cv"],
  ])("with a CV of %j, a new person starts at %s", async (cv, name, href) => {
    withApply(dash({ campaign: { state: "none" } }), {
      "GET /api/notes": () => ({
        json: { role: "", content: cv, updated_at: null },
      }),
    });
    renderApp(<App />, "/dashboard");
    expect(await screen.findByRole("link", { name })).toHaveAttribute(
      "href",
      href,
    );
  });

  it("sends someone who wants Auto-Apply and has no CV to setup, whose first step takes it", async () => {
    withApply(dash({ campaign: { state: "none" } }), {
      "GET /api/me": () => ({
        json: {
          ...ME,
          onboarded: true,
          autoapply: true,
          onboarding: { help: ["auto_apply"] },
        },
      }),
      "GET /api/notes": () => ({
        json: { role: "", content: "", updated_at: null },
      }),
    });
    renderApp(<App />, "/dashboard");
    expect(
      await screen.findByRole("link", { name: "Add your CV" }),
    ).toHaveAttribute("href", "/auto-apply/setup");
  });

  it("shows who answered, and opens everything that is waiting", async () => {
    withApply(
      dash({
        needs_input: [
          application({
            id: "q1",
            status: "needs_input",
            needs_input: [{ question: "What is your notice period?" }],
          }),
        ],
        replies: [application({ id: "r1", recruiting_stage: "invited" })],
      }),
    );
    renderApp(<App />, "/dashboard");
    const replies = within(
      await screen.findByRole("region", { name: "Replies" }),
    );
    expect(
      replies.getByRole("link", { name: /Acme.*Invited to interview/ }),
    ).toHaveAttribute("href", "/auto-apply/applications/r1");
    await userEvent.click(
      screen.getByRole("link", { name: "1 waiting for you" }),
    );
    expect(
      await screen.findByRole("link", { name: /notice period/ }),
    ).toHaveAttribute("href", "/auto-apply/applications/q1");
  });

  it("says so when Auto-Apply cannot be loaded, and keeps the rest of the page", async () => {
    withApply(
      {},
      {
        "GET /api/autoapply/dashboard": () => ({ status: 404, json: {} }),
      },
    );
    renderApp(<App />, "/dashboard");
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Start interview" }),
    ).toHaveAttribute("href", "/session/new");
    expect(
      await screen.findByRole("link", { name: "Past interviews" }),
    ).toHaveAttribute("href", "/sessions");
  });
});

describe("DashboardPage: greeting and focus", () => {
  const asJordan = {
    ...ME,
    full_name: "Jordan Reyes",
    onboarded: true,
    onboarding: {
      goal: "new_job",
      level: "senior",
      timeline: "this_week",
      focus: ["structure", "company"],
    },
  };

  it("greets the person by first name, and starts them on an interview without Auto-Apply", async () => {
    mockApi(base({ "GET /api/me": () => ({ json: asJordan }) }));
    renderApp(<App />, "/dashboard");
    expect(
      await screen.findByRole("heading", { name: "Hi, Jordan" }),
    ).toBeInTheDocument();
    expect(
      await screen.findByRole("link", { name: /New interview/ }),
    ).toHaveAttribute("href", "/session/new");
    expect(screen.queryByRole("searchbox", { name: /Search jobs/ })).toBeNull();
  });

  it("just says hi when there is no name yet, never guessing one from the email", async () => {
    mockApi(
      base({
        "GET /api/me": () => ({
          json: { ...ME, onboarded: true, full_name: null },
        }),
      }),
    );
    renderApp(<App />, "/dashboard");
    expect(
      await screen.findByRole("heading", { name: "Hi" }),
    ).toBeInTheDocument();
  });

  it.each([
    ["Jordan Reyes", "Jordan"],
    ["  ada   lovelace ", "ada"],
    ["Madonna", "Madonna"],
    ["O\u2019Neil Smith", "O\u2019Neil"],
    ["李小龍", "李小龍"],
    [null, ""],
    ["", ""],
  ])("takes the first word of %j as the first name", (full, first) => {
    expect(firstName(full)).toBe(first);
  });

  it("shows the chosen focus areas and advice for the timeline, with a way to change them", async () => {
    mockApi(base({ "GET /api/me": () => ({ json: asJordan }) }));
    renderApp(<App />, "/dashboard");
    const card = within(
      await screen.findByRole("region", { name: "Your focus" }),
    );
    expect(card.getByText(/Structuring my answers/)).toBeInTheDocument();
    expect(card.getByText(/Company questions/)).toBeInTheDocument();
    expect(card.getByText(PLAN.this_week)).toBeInTheDocument();
    expect(card.getByRole("link", { name: "Update" })).toHaveAttribute(
      "href",
      "/onboarding",
    );
  });

  it("has no focus card for someone who skipped onboarding", async () => {
    mockApi(
      base({
        "GET /api/me": () => ({ json: { ...asJordan, onboarding: null } }),
      }),
    );
    renderApp(<App />, "/dashboard");
    await screen.findByText("Hi, Jordan");
    expect(screen.queryByRole("region", { name: "Your focus" })).toBeNull();
  });
});

describe("DashboardPage: sessions card", () => {
  const credits = (over: Record<string, unknown> = {}) => ({
    sessions_available: 1,
    trial_available: true,
    referral_credits_available: 0,
    paid_credits_available: 0,
    payments_enabled: false,
    referral_code: "abc23xyz",
    referral_link: "x",
    referrals_qualified: 1,
    referrals_per_reward: 3,
    referrals_to_next_reward: 2,
    rewards_earned: 0,
    rewards_redeemable: 0,
    ...over,
  });

  it("shows the free interview, and that it is used", async () => {
    let left = 1;
    mockApi(
      base({
        "GET /api/billing": () => ({
          json: credits({ sessions_available: left }),
        }),
      }),
    );
    const { unmount } = renderApp(<App />, "/dashboard");
    expect(
      await screen.findByRole("region", { name: "1 interview left" }),
    ).toBeInTheDocument();
    unmount();
    left = 0;
    renderApp(<App />, "/dashboard");
    expect(
      await screen.findByRole("region", { name: "Free interview used" }),
    ).not.toHaveTextContent("coming soon");
  });
});

describe("inside the phone app", () => {
  afterEach(() => {
    delete window.Capacitor;
  });

  it("shows the phone home instead of the live-interview dashboard", async () => {
    window.Capacitor = { isNativePlatform: () => true };
    mockApi(base());
    renderApp(<App />, "/dashboard");
    expect(
      await screen.findByRole("heading", { name: "Hi" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Readiness" })).toBeNull();
    expect(screen.queryByText("Interview summary")).toBeNull();
  });

  it("shows past interviews and shortcuts to someone without Auto-Apply", async () => {
    window.Capacitor = { isNativePlatform: () => true };
    mockApi(
      base({
        "GET /api/sessions": () => ({
          json: {
            items: [
              {
                id: "s1",
                started_at: "2026-11-16T10:00:00Z",
                ended_at: "x",
                duration_seconds: 125,
                status: "ended",
                company_id: "b",
                company_name: "Beta",
                question_count: 4,
              },
            ],
            next_cursor: null,
          },
        }),
      }),
    );
    renderApp(<App />, "/dashboard");
    const recent = within(
      await screen.findByRole("region", { name: "Recent" }),
    );
    expect(await recent.findByRole("link", { name: /^Beta/ })).toHaveAttribute(
      "href",
      "/sessions/s1",
    );
    const quick = within(screen.getByRole("region", { name: "Quick actions" }));
    expect(quick.getByRole("link", { name: "Interview" })).toHaveAttribute(
      "href",
      "/session/new",
    );
  });

  it("lets the phone app start an interview, listening through the microphone", async () => {
    window.Capacitor = { isNativePlatform: () => true };
    mockApi(base());
    renderApp(<App />, "/session/new");
    expect(
      await screen.findByRole("heading", { name: "Start an interview" }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/listens through its microphone/),
    ).toBeInTheDocument();
  });
});
