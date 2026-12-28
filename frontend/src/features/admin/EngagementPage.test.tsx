import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { App } from "../../app/App";
import { mockApi, renderApp, stubSupportedBrowser } from "../../test-utils";

beforeEach(() => stubSupportedBrowser());
afterEach(() => vi.restoreAllMocks());

const staff = {
  "GET /api/admin/auth/me": () => ({
    json: { email: "boss@example.com", full_name: null },
  }),
  "GET /api/billing": () => ({ status: 404, json: {} }),
};

const data = (over: object = {}) => ({
  days: 30,
  has_data: true,
  data_since: "2026-11-01T00:00:00Z",
  people: 120,
  people_prev: 100,
  devices: 210,
  sessions: 640,
  sessions_prev: 700,
  dau: 30,
  wau: 80,
  mau: 120,
  stickiness_pct: 25,
  median_session_seconds: 420,
  screens_per_session: 4.5,
  engaged_minutes_per_person: 38.5,
  error_session_pct: 3.1,
  offline_session_pct: 0.8,
  series: [
    {
      day: "2026-11-24",
      users: 20,
      devices: 30,
      sessions: 50,
      engaged_minutes: 300,
    },
    {
      day: "2026-11-25",
      users: 25,
      devices: 35,
      sessions: 60,
      engaged_minutes: 360,
    },
  ],
  platforms: [
    {
      key: "ios",
      devices: 90,
      users: 70,
      sessions: 300,
      engaged_minutes: 2000,
      share_pct: 46.9,
    },
    {
      key: "windows",
      devices: 30,
      users: 25,
      sessions: 120,
      engaged_minutes: 900,
      share_pct: 18.8,
    },
  ],
  form_factors: [
    {
      key: "phone",
      devices: 100,
      users: 80,
      sessions: 340,
      engaged_minutes: 2100,
      share_pct: 53.1,
    },
  ],
  versions: [{ platform: "ios", app_version: "1.4.2", devices: 80 }],
  screens: [
    { route: "/dashboard", views: 900, people: 110, avg_seconds: 75 },
    {
      route: "/auto-apply/applications",
      views: 700,
      people: 90,
      avg_seconds: 60,
    },
  ],
  features: [
    { key: "cv_upload", kind: "feature", uses: 40, people: 38 },
    { key: "nav.companies", kind: "interaction", uses: 300, people: 90 },
  ],
  errors: [
    {
      kind: "typeerror",
      route: "/session/:id",
      count: 12,
      devices: 5,
      last_seen: "2026-11-25T10:00:00Z",
    },
  ],
  load: [{ platform: "ios", p50_ms: 1800, p95_ms: 4200, samples: 400 }],
  retention: [
    { day: 1, cohort: 50, returned: 20, pct: 40 },
    { day: 7, cohort: 30, returned: 9, pct: 30 },
    { day: 30, cohort: 0, returned: 0, pct: null },
  ],
  devices_prev: 180,
  countries: [
    {
      country: "Nigeria",
      visitors: 90,
      users: 60,
      visits: 300,
      engaged_minutes: 1200,
      share_pct: 47,
    },
  ],
  cities: [
    {
      country: "Nigeria",
      city: "Lagos",
      visitors: 40,
      users: 30,
      visits: 120,
      engaged_minutes: 500,
      share_pct: 60,
    },
  ],
  signups: [{ country: "Nigeria", people: 12 }],
  known_countries: ["Ghana", "Nigeria"],
  website: {
    visits: 900,
    views: 2100,
    days: [{ key: "2026-11-25", visits: 900, views: 2100 }],
    countries: [{ key: "Nigeria", visits: 800, views: 1900 }],
    sources: [{ key: "whatsapp", visits: 500, views: 1000 }],
    pages: [{ key: "/", visits: 900, views: 1500 }],
  },
  ...over,
});
const tab = (name: string) =>
  userEvent.click(screen.getByRole("button", { name }));

describe("admin console: engagement", () => {
  it("shows who is active, where, what they use and what breaks, across devices", async () => {
    mockApi({
      ...staff,
      "GET /api/admin/engagement": () => ({ json: data() }),
    });
    renderApp(<App />, "/admin/engagement");
    const nums = within(await screen.findByLabelText("Engagement numbers"));
    expect(nums.getByText("210")).toBeInTheDocument(); // visitors
    expect(nums.getByText("120")).toBeInTheDocument(); // signed in
    expect(nums.getByText("7 min 0 s")).toBeInTheDocument(); // a typical visit
    expect(nums.getByText("38.5 min")).toBeInTheDocument();
    expect(nums.getByText("Applications")).toBeInTheDocument(); // most used, not just the first page
    expect(nums.getByText("Nigeria")).toBeInTheDocument();
    expect(screen.getByText("20 of 50 people")).toBeInTheDocument();
    expect(screen.getByText("too early to say")).toBeInTheDocument();
    await tab("Website");
    expect(screen.getByText("WhatsApp")).toBeInTheDocument();
    await tab("Places");
    expect(screen.getByText("Lagos, Nigeria")).toBeInTheDocument();
    await tab("Pages");
    expect(screen.getByText("/dashboard")).toBeInTheDocument();
    await tab("Features");
    const feats = within(screen.getByRole("table", { name: "Features" }));
    expect(feats.getByText("Uploaded a CV")).toBeInTheDocument();
    expect(feats.getByText("Button")).toBeInTheDocument();
    await tab("Devices");
    expect(screen.getAllByText("iPhone app").length).toBeGreaterThan(0);
    expect(screen.getByText("Phone")).toBeInTheDocument();
    await tab("Health");
    const errs = within(
      screen.getByRole("table", { name: "Interface errors" }),
    );
    expect(errs.getByText("typeerror")).toBeInTheDocument();
    expect(screen.getByText("1.8 s", { exact: false })).toBeInTheDocument();
    // a link in the sidebar leads here
    expect(
      within(
        screen.getByRole("navigation", { name: "Admin sections" }),
      ).getByRole("link", { name: "Engagement" }),
    ).toHaveAttribute("aria-current", "page");
  });

  it("says so plainly before anything has been recorded", async () => {
    mockApi({
      ...staff,
      "GET /api/admin/engagement": () => ({
        json: data({
          has_data: false,
          data_since: null,
          people: 0,
          series: [],
        }),
      }),
    });
    renderApp(<App />, "/admin/engagement");
    expect(
      await screen.findByText(/nothing recorded yet/i),
    ).toBeInTheDocument();
  });

  it("asks again for another window", async () => {
    const calls = mockApi({
      ...staff,
      "GET /api/admin/engagement": () => ({ json: data() }),
    });
    renderApp(<App />, "/admin/engagement");
    await screen.findByLabelText("Engagement numbers");
    await userEvent.selectOptions(screen.getByLabelText("Window"), "7");
    await screen.findByLabelText("Engagement numbers");
    expect(
      calls.filter((c) => c.key === "GET /api/admin/engagement").length,
    ).toBeGreaterThan(1);
  });

  it("narrows to one country, and downloads what is on screen", async () => {
    mockApi({
      ...staff,
      "GET /api/admin/engagement": () => ({ json: data() }),
    });
    renderApp(<App />, "/admin/engagement");
    await userEvent.selectOptions(
      await screen.findByLabelText("Country"),
      "Ghana",
    );
    await userEvent.click(screen.getByText("Download"));
    const link = await screen.findByRole("link", { name: /Every visit/ });
    expect(link).toHaveAttribute(
      "href",
      expect.stringMatching(/export\?what=visits&days=30&country=Ghana$/),
    );
  });
});
