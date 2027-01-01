import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { App } from "../../../app/App";
import { mockApi, renderApp, stubSupportedBrowser } from "../../../test-utils";

beforeEach(() => stubSupportedBrowser());
afterEach(() => vi.restoreAllMocks());

const builder = {
  fields: [
    {
      key: "signed_up_days",
      label: "Joined",
      group: "Journey",
      kind: "number",
      hint: "How long ago they signed up",
      unit: "days ago",
      options: [],
      ops: [
        { value: ">=", label: "at least" },
        { value: "<=", label: "at most" },
        { value: "=", label: "exactly" },
      ],
    },
    {
      key: "platform",
      label: "Uses",
      group: "Platform",
      kind: "choice",
      hint: "",
      unit: "",
      options: [
        { value: "web", label: "Website" },
        { value: "android", label: "Android app" },
      ],
      ops: [
        { value: "is", label: "is" },
        { value: "is_not", label: "is not" },
      ],
    },
  ],
  tags: [],
  platforms: [
    { value: "web", label: "Website" },
    { value: "android", label: "Android app" },
    { value: "ios", label: "iPhone / iPad app" },
  ],
};

const segment = {
  id: "s1",
  name: "Newcomers",
  description: "First week",
  rules: {
    match: "all",
    conditions: [{ field: "signed_up_days", op: "<=", value: 7 }],
  },
  summary: "Joined at most 7 days ago",
  people: 12,
  used_by: 1,
  updated_at: "2026-11-28T00:00:00Z",
};

const staff = (routes: Record<string, () => object> = {}) =>
  mockApi({
    "GET /api/admin/auth/me": () => ({
      json: { email: "boss@example.com", full_name: null },
    }),
    "GET /api/admin/marketing/builder": () => ({ json: builder }),
    "GET /api/admin/marketing/segments": () => ({
      json: { total_people: 100, segments: [segment] },
    }),
    ...routes,
  });

describe("marketing: tabs", () => {
  it("moves between the four parts of Marketing", async () => {
    staff({
      "GET /api/admin/marketing/tags": () => ({
        json: { tags: [], people_tagged: 0 },
      }),
    });
    renderApp(<App />, "/admin/marketing/segments");
    const nav = within(
      await screen.findByRole("navigation", { name: "Marketing sections" }),
    );
    for (const name of [
      "Acquisition",
      "Segments",
      "In-app notifications",
      "Tags",
    ])
      expect(nav.getByRole("link", { name })).toBeInTheDocument();
    await userEvent.click(nav.getByRole("link", { name: "Tags" }));
    expect(
      await screen.findByRole("heading", { name: "Tags" }),
    ).toBeInTheDocument();
  });
});

describe("marketing: segments", () => {
  it("lists segments with who is in them", async () => {
    staff();
    renderApp(<App />, "/admin/marketing/segments");
    expect(await screen.findByText("Newcomers")).toBeInTheDocument();
    expect(screen.getByText("Joined at most 7 days ago")).toBeInTheDocument();
    expect(screen.getByText("12")).toBeInTheDocument();
    expect(screen.getByText(/used by 1 notification/)).toBeInTheDocument();
  });

  it("builds a segment from a starter, shows who it picks and saves it", async () => {
    const calls = staff({
      "POST /api/admin/marketing/segments/preview": () => ({
        json: {
          count: 4,
          total: 100,
          summary: "Joined at most 7 days ago",
          sample: [{ id: "u1", email: "a@x.com", name: "Ada" }],
        },
      }),
      "POST /api/admin/marketing/segments": () => ({
        status: 201,
        json: { ...segment, id: "s2", name: "Joined this week" },
      }),
    });
    renderApp(<App />, "/admin/marketing/segments");
    await userEvent.click(
      await screen.findByRole("button", { name: "+ New segment" }),
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Joined this week" }),
    );
    const live = await screen.findByText(/4 people match/);
    expect(live).toBeInTheDocument();
    expect(screen.getByText(/For example: Ada/)).toBeInTheDocument();
    await userEvent.click(
      screen.getByRole("button", { name: "Create segment" }),
    );
    await waitFor(() =>
      expect(
        calls.some((c) => c.key === "POST /api/admin/marketing/segments"),
      ).toBe(true),
    );
    const saved = calls.find(
      (c) => c.key === "POST /api/admin/marketing/segments",
    );
    expect(saved?.body).toMatchObject({
      name: "Joined this week",
      rules: {
        match: "all",
        conditions: [{ field: "signed_up_days", op: "<=", value: 7 }],
      },
    });
  });

  it("changes a condition to a different kind of question", async () => {
    staff({
      "POST /api/admin/marketing/segments/preview": () => ({
        json: { count: 0, total: 100, summary: "", sample: [] },
      }),
    });
    renderApp(<App />, "/admin/marketing/segments");
    await userEvent.click(
      await screen.findByRole("button", { name: "+ New segment" }),
    );
    await userEvent.click(
      screen.getByRole("button", { name: "+ Add a condition" }),
    );
    await userEvent.selectOptions(
      screen.getByLabelText("Condition 1: what to look at"),
      "platform",
    );
    expect(screen.getByLabelText("Condition 1: choice")).toHaveValue("web");
    await userEvent.selectOptions(
      screen.getByLabelText("Condition 1: choice"),
      "android",
    );
    expect(screen.getByLabelText("Condition 1: choice")).toHaveValue("android");
  });

  it("tags everyone in a segment", async () => {
    const calls = staff({
      "POST /api/admin/marketing/segments/s1/tag": () => ({
        status: 201,
        json: { tag: "welcome-wave", newly_tagged: 12 },
      }),
    });
    renderApp(<App />, "/admin/marketing/segments");
    await userEvent.click(
      await screen.findByRole("button", { name: "Tag everyone" }),
    );
    await userEvent.type(screen.getByLabelText("Tag"), "Welcome Wave");
    await userEvent.click(screen.getByRole("button", { name: "Add tag" }));
    expect(
      await screen.findByText("Tagged 12 people “welcome-wave”."),
    ).toBeInTheDocument();
    expect(
      calls.find((c) => c.key === "POST /api/admin/marketing/segments/s1/tag")
        ?.body,
    ).toEqual({ tag: "Welcome Wave" });
  });
});

const live = {
  id: "n1",
  title: "Africa is here",
  body: "Try it",
  kind: "info",
  cta_label: null,
  cta_url: null,
  segment_id: "s1",
  segment_name: "Newcomers",
  platforms: ["android"],
  starts_at: "2026-11-28T10:00:00Z",
  ends_at: null,
  show_days: 7,
  dismissible: true,
  status: "live",
  stats: {
    audience: 12,
    reached: 6,
    views: 9,
    dismissed: 2,
    clicked: 3,
    by_platform: { android: 6 },
  },
};

describe("marketing: in-app notifications", () => {
  it("shows each notification's status and how it did", async () => {
    staff({
      "GET /api/admin/marketing/announcements": () => ({
        json: { items: [live] },
      }),
    });
    renderApp(<App />, "/admin/marketing/notifications");
    expect(await screen.findByText("Africa is here")).toBeInTheDocument();
    expect(screen.getByText("On now")).toBeInTheDocument();
    expect(screen.getByText(/Newcomers · Android app/)).toBeInTheDocument();
    expect(screen.getByText(/Seen on: Android app 6/)).toBeInTheDocument();
    const stats = within(screen.getByRole("list", { name: "Notifications" }));
    expect(stats.getByText("Saw it").nextSibling).toHaveTextContent("6 50%");
  });

  it("pauses a live notification", async () => {
    const calls = staff({
      "GET /api/admin/marketing/announcements": () => ({
        json: { items: [live] },
      }),
      "POST /api/admin/marketing/announcements/n1/pause": () => ({
        json: { ...live, status: "paused" },
      }),
    });
    renderApp(<App />, "/admin/marketing/notifications");
    await userEvent.click(await screen.findByRole("button", { name: "Pause" }));
    await waitFor(() =>
      expect(
        calls.some(
          (c) => c.key === "POST /api/admin/marketing/announcements/n1/pause",
        ),
      ).toBe(true),
    );
  });

  it("composes one: previews it, explains the schedule and publishes", async () => {
    const calls = staff({
      "GET /api/admin/marketing/announcements": () => ({ json: { items: [] } }),
      "POST /api/admin/marketing/announcements": () => ({
        status: 201,
        json: live,
      }),
    });
    renderApp(<App />, "/admin/marketing/notifications");
    await userEvent.click(
      await screen.findByRole("button", { name: "+ New notification" }),
    );
    await userEvent.type(screen.getByLabelText("Headline"), "Africa is here");
    // the preview is what people will see
    expect(
      within(screen.getByRole("status", { name: "Announcement" })).getByText(
        "Africa is here",
      ),
    ).toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText("Audience"), "s1");
    await userEvent.click(
      screen.getByLabelText("Every device (website, desktop and phone apps)"),
    );
    await userEvent.click(screen.getByLabelText("Android app"));
    await userEvent.click(
      screen.getByLabelText("Stop showing it to each person after"),
    );
    expect(
      screen.getByText(
        /Newcomers \(12 people\), on Android app, starting now, until you stop it\. Each person sees it for 7 days/,
      ),
    ).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Publish now" }));
    await waitFor(() =>
      expect(
        calls.some((c) => c.key === "POST /api/admin/marketing/announcements"),
      ).toBe(true),
    );
    expect(
      calls.find((c) => c.key === "POST /api/admin/marketing/announcements")
        ?.body,
    ).toMatchObject({
      title: "Africa is here",
      segment_id: "s1",
      platforms: ["android"],
      starts_at: null,
      ends_at: null,
      show_days: 7,
      dismissible: true,
    });
  });

  it("will not publish without a headline, or with half a button", async () => {
    staff({
      "GET /api/admin/marketing/announcements": () => ({ json: { items: [] } }),
    });
    renderApp(<App />, "/admin/marketing/notifications");
    await userEvent.click(
      await screen.findByRole("button", { name: "+ New notification" }),
    );
    const publish = screen.getByRole("button", { name: "Publish now" });
    expect(publish).toBeDisabled();
    await userEvent.type(screen.getByLabelText("Headline"), "Hello");
    expect(publish).toBeEnabled();
    await userEvent.type(screen.getByLabelText(/Button words/), "Go");
    expect(publish).toBeDisabled(); // a button needs somewhere to go
    await userEvent.type(screen.getByLabelText("Where the button goes"), "/x");
    expect(publish).toBeEnabled();
  });
});

describe("marketing: tags", () => {
  it("groups tags and shows how many people have each", async () => {
    const calls = staff({
      "GET /api/admin/marketing/tags": () => ({
        json: {
          people_tagged: 30,
          tags: [
            {
              tag: "no-cv",
              label: "No CV yet",
              group: "Experience",
              description: "Has not uploaded a CV.",
              source: "auto",
              people: 18,
            },
            {
              tag: "vip",
              label: "vip",
              group: "Yours",
              description: "Added by the team.",
              source: "manual",
              people: 2,
            },
          ],
        },
      }),
      "POST /api/admin/marketing/tags/refresh": () => ({
        json: { tags: [], people_tagged: 0 },
      }),
    });
    renderApp(<App />, "/admin/marketing/tags");
    expect(await screen.findByText("No CV yet")).toBeInTheDocument();
    expect(screen.getByText("18")).toBeInTheDocument();
    expect(screen.getByText("automatic")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Remove from everyone" }),
    ).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Refresh now" }));
    await waitFor(() =>
      expect(
        calls.some((c) => c.key === "POST /api/admin/marketing/tags/refresh"),
      ).toBe(true),
    );
  });
});

describe("marketing: tags on a person", () => {
  const user = {
    id: "u1",
    email: "ada@x.com",
    full_name: "Ada",
    created_at: "2026-11-01T00:00:00Z",
    last_active_at: null,
    sessions: 0,
    companies: 0,
    has_cv: false,
    onboarded: true,
    credits_available: 1,
    referrals_counted: 0,
    referrals_held: 0,
    signup_method: "google",
    utm_source: null,
    referred: false,
    is_admin: false,
    tags: [
      { tag: "no-cv", label: "No CV yet", source: "auto" },
      { tag: "vip", label: "vip", source: "manual" },
    ],
  };
  it("shows tags in the list and lets you add and remove your own", async () => {
    const calls = staff({
      "GET /api/admin/users": () => ({
        json: { total: 1, items: [user] },
      }),
      "GET /api/admin/users/u1": () => ({
        json: {
          user,
          applications: { sent: 0, unconfirmed: 0, by_hand: 0 },
          credits: { trial: 1, gifted: 0, referral: 0, paid: 0, used: 0 },
          referral_code: "abc",
          referred_by: null,
          invited: 0,
          held: 0,
          emails_sent: 0,
          emails_failed: 0,
          onboarding: null,
          attribution: null,
          timeline: [],
        },
      }),
      "POST /api/admin/marketing/users/u1/tags": () => ({
        status: 201,
        json: { tag: "beta-tester", newly_tagged: 1 },
      }),
      "DELETE /api/admin/marketing/users/u1/tags/vip": () => ({ status: 204 }),
    });
    const { unmount } = renderApp(<App />, "/admin/users");
    expect(await screen.findByText("No CV yet")).toBeInTheDocument();
    unmount();
    renderApp(<App />, "/admin/users/u1");
    await userEvent.type(
      await screen.findByRole("textbox", { name: "Add a tag" }),
      "Beta Tester",
    );
    await userEvent.click(screen.getByRole("button", { name: "Add" }));
    await userEvent.click(
      screen.getByRole("button", { name: "Remove tag vip" }),
    );
    await waitFor(() => {
      expect(
        calls.some((c) => c.key === "POST /api/admin/marketing/users/u1/tags"),
      ).toBe(true);
      expect(
        calls.some(
          (c) => c.key === "DELETE /api/admin/marketing/users/u1/tags/vip",
        ),
      ).toBe(true);
    });
    // automatic tags cannot be removed by hand
    expect(
      screen.queryByRole("button", { name: "Remove tag No CV yet" }),
    ).toBeNull();
  });
});
