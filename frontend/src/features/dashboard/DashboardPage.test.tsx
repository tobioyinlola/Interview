import { vi } from "vitest";
import { screen, within } from "@testing-library/react";

import { App } from "../../app/App";
import { PLAN } from "../onboarding/content";
import { firstName } from "./DashboardPage";
import { greeting } from "../account/greeting";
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
      ...over,
    }),
  );

describe("DashboardPage (FR-33)", () => {
  it("leads with today's applications, and the numbers open the matching list", async () => {
    withApply(
      dash({
        usage: {
          applications_used: 2,
          applications_cap: 20,
          outreach_used: 0,
          outreach_cap: 0,
        },
        counts: { submitted: 6, sent_email: 1, queued: 3, apply_yourself: 4 },
      }),
    );
    renderApp(<App />, "/dashboard");
    const today = within(await screen.findByRole("region", { name: "Today" }));
    expect(today.getByText("2 applications sent today")).toBeInTheDocument();
    expect(today.getByRole("progressbar")).toHaveAttribute(
      "aria-valuenow",
      "2",
    );
    expect(
      today.getByRole("link", { name: "Open Auto-Apply" }),
    ).toHaveAttribute("href", "/auto-apply");
    const numbers = within(
      screen.getByRole("navigation", { name: "Your numbers" }),
    );
    await numbers.findByText("Credits");
    for (const [name, href] of [
      [/^Sent\s*7$/, "/auto-apply/applications?show=sent"],
      [/^Going out next\s*3$/, "/auto-apply/applications?show=ready"],
      [/^For you to submit\s*4$/, "/auto-apply/applications?show=apply"],
      [/^Credits\s*35$/, "/plans"],
    ] as const)
      expect(numbers.getByRole("link", { name })).toHaveAttribute("href", href);
    // nothing is waiting and nobody has answered: no empty boxes
    expect(screen.queryByRole("region", { name: "Needs you" })).toBeNull();
    expect(screen.queryByRole("region", { name: "Replies" })).toBeNull();
    expect(screen.getByText("Nothing has gone out yet.")).toBeInTheDocument();
  });

  it.each([
    ["Led a launch.", "Set up Auto-Apply", "/auto-apply/setup"],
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
    expect(screen.queryByRole("progressbar")).toBeNull();
  });

  it("shows what is waiting, who answered and what went out, each opening its application", async () => {
    withApply(
      dash({
        primary: {
          kind: "answer",
          label: "Resolve the question",
          href: "/auto-apply/applications/q1",
        },
        needs_input: [
          application({
            id: "q1",
            status: "needs_input",
            needs_input: [{ question: "What is your notice period?" }],
          }),
        ],
        replies: [application({ id: "r1", recruiting_stage: "invited" })],
        recent: [application()],
      }),
    );
    renderApp(<App />, "/dashboard");
    const link = async (region: string, name: RegExp) =>
      within(await screen.findByRole("region", { name: region })).getByRole(
        "link",
        { name },
      );
    expect(await link("Today", /Resolve the question/)).toHaveAttribute(
      "href",
      "/auto-apply/applications/q1",
    );
    expect(await link("Needs you", /notice period/)).toHaveAttribute(
      "href",
      "/auto-apply/applications/q1",
    );
    expect(await link("Replies", /Acme.*Invited to interview/)).toHaveAttribute(
      "href",
      "/auto-apply/applications/r1",
    );
    expect(
      await link("Recent applications", /Product Manager.*Submitted/),
    ).toHaveAttribute("href", "/auto-apply/applications/a1");
    expect(await link("Recent applications", /See all/)).toHaveAttribute(
      "href",
      "/auto-apply/applications",
    );
  });

  it("still has a first page when Auto-Apply is off or cannot be loaded", async () => {
    withApply(
      {},
      {
        "GET /api/autoapply/dashboard": () => ({ status: 404, json: {} }),
      },
    );
    renderApp(<App />, "/dashboard");
    expect(
      await screen.findByRole("link", { name: /New interview/ }),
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

  it("greets the person by first name for the time of day, with a smile", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 10, 24, 9, 0) });
    try {
      mockApi(base({ "GET /api/me": () => ({ json: asJordan }) }));
      renderApp(<App />, "/dashboard");
      const hello = await screen.findByRole("heading", {
        name: /^Good morning, Jordan/,
      });
      expect(hello).toHaveTextContent("Good morning, Jordan 😊");
      expect(hello.querySelector("[aria-hidden=true]")).toHaveTextContent("😊");
      expect(screen.queryByText(/^Hello/)).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it.each([
    [8, "Good morning"],
    [13, "Good afternoon"],
    [20, "Good evening"],
  ])("at %i o'clock it says %s", (hour, words) => {
    expect(greeting(hour)).toBe(words);
  });

  it("just says hello when there is no name yet, never guessing one from the email", async () => {
    mockApi(
      base({
        "GET /api/me": () => ({
          json: { ...ME, onboarded: true, full_name: null },
        }),
      }),
    );
    renderApp(<App />, "/dashboard");
    const hello = await screen.findByRole("heading", {
      name: /^Good (morning|afternoon|evening)/,
    });
    expect(hello).toHaveTextContent(
      /^Good (morning|afternoon|evening), there 😊$/,
    );
    expect(hello.textContent).not.toMatch(/me@|example/i);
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
    await screen.findByText(/^Good (morning|afternoon|evening), Jordan/);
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

  it("shows the sessions available and progress toward a free one", async () => {
    mockApi(base({ "GET /api/billing": () => ({ json: credits() }) }));
    renderApp(<App />, "/dashboard");
    const card = within(
      await screen.findByRole("region", { name: "Your sessions" }),
    );
    expect(await card.findByText(/session available/)).toBeInTheDocument();
    expect(card.getByText(/1 of 3 friends invited/)).toBeInTheDocument();
    expect(card.getByRole("link", { name: "Invite friends" })).toHaveAttribute(
      "href",
      "/referrals",
    );
  });

  it("offers to claim earned Pro days, and says payments are coming when none are left", async () => {
    mockApi(
      base({
        "GET /api/billing": () => ({
          json: credits({
            sessions_available: 0,
            trial_available: false,
            rewards_earned: 1,
            rewards_redeemable: 1,
          }),
        }),
      }),
    );
    renderApp(<App />, "/dashboard");
    const card = within(
      await screen.findByRole("region", { name: "Your sessions" }),
    );
    expect(
      await card.findByRole("link", { name: "Claim your free Pro days" }),
    ).toBeInTheDocument();
    expect(card.getByText(/Payments are coming soon/)).toBeInTheDocument();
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
      await screen.findByRole("heading", { name: "Home" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Readiness" })).toBeNull();
    expect(screen.queryByText("Interview summary")).toBeNull();
  });

  it("shows interviews and applications together in Recent, newest first, with their links", async () => {
    window.Capacitor = { isNativePlatform: () => true };
    mockApi(
      base({
        "GET /api/me": () => ({
          json: { ...ME, autoapply: true, startup_outreach: true },
        }),
        "GET /api/autoapply/mailbox": () => ({ json: { connected: true } }),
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
        "GET /api/autoapply/dashboard": () => ({
          json: {
            demo: false,
            state: "running",
            primary: { kind: "preferences", label: "x", href: "/auto-apply" },
            campaign: { state: "active", day: 2, days_total: 30 },
            paused: false,
            mailbox: { connected: false, address: null, status: "none" },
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
            recent: [
              {
                id: "a1",
                status: "submitted",
                channel: "form",
                score: 1,
                needs_input: [],
                skip_reason: null,
                recruiting_stage: null,
                created_at: "2026-11-18T09:00:00Z",
                updated_at: "2026-11-18T09:00:00Z",
                posting: {
                  id: "p1",
                  company: "Acme",
                  title: "Product Manager",
                  region: null,
                  arrangement: null,
                  application_url: "https://jobs.example/pm",
                  source: "x",
                },
              },
            ],
          },
        }),
      }),
    );
    renderApp(<App />, "/dashboard");
    const recent = within(
      await screen.findByRole("region", { name: "Recent" }),
    );
    const app = await recent.findByRole("link", { name: /^Product Manager/ });
    expect(app).toHaveAttribute("href", "/auto-apply/applications/a1");
    expect(
      recent.getByRole("link", { name: "Open the job: Product Manager" }),
    ).toHaveAttribute("href", "https://jobs.example/pm");
    const interview = recent.getByRole("link", { name: /^Beta/ });
    expect(interview).toHaveAttribute("href", "/sessions/s1");
    // the application is newer, so it comes first
    const links = recent.getAllByRole("link").map((l) => l.textContent ?? "");
    expect(links.findIndex((t) => /^Product Manager/.test(t))).toBeLessThan(
      links.findIndex((t) => /^Beta/.test(t)),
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
