import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { App } from "../../app/App";
import {
  BILLING,
  ME,
  mockApi,
  renderApp,
  stubSupportedBrowser,
} from "../../test-utils";

beforeEach(() => {
  stubSupportedBrowser();
  // jsdom has the element but not the method that opens it
  HTMLDialogElement.prototype.showModal ??= function () {
    this.open = true;
  };
});
afterEach(() => vi.restoreAllMocks());

const job = (id: string, title: string, over: object = {}) => ({
  id,
  status: "eligible",
  channel: null,
  score: 1,
  fit: 88,
  fits: ["role", "location", "salary"],
  picked: false,
  saved: false,
  needs_input: [],
  skip_reason: null,
  recruiting_stage: null,
  created_at: "2026-11-18T09:00:00Z",
  updated_at: "2026-11-18T09:00:00Z",
  posting: {
    id: `p-${id}`,
    company: "Acme",
    title,
    summary: "Own the roadmap.",
    region: "Lagos",
    arrangement: "remote",
    contract: "full_time",
    seniority: null,
    salary_min: 4500,
    salary_max: 6000,
    salary_currency: "USD",
    salary_period: "month",
    application_url: null,
    source: "x",
  },
  ...over,
});

/** Someone whose search is running, with a server that remembers swipes and bookmarks. */
function signedIn({
  deck = [job("a", "Designer"), job("b", "Engineer")],
  waiting = 0,
  cap = 3,
  canPay = true,
  more = { queue: 43 } as object,
} = {}) {
  const passed = new Map<string, unknown>();
  const left = () => deck.filter((a) => !passed.has(a.id));
  const choose = (id: string) => (r: { body: unknown }) => {
    const { choice } = r.body as { choice: string };
    if (choice === "undo") passed.delete(id);
    else passed.set(id, choice);
    return { json: deck.find((a) => a.id === id) };
  };
  return mockApi({
    "GET /api/me": () => ({
      json: { ...ME, onboarded: true, tour_done: true, autoapply: true },
    }),
    "GET /api/notes": () => ({ json: { content: "cv" } }),
    "GET /api/companies": () => ({ json: [] }),
    "GET /api/sessions": () => ({ json: { items: [], next_cursor: null } }),
    "GET /api/billing": () => ({
      json: { ...BILLING, payments_enabled: canPay },
    }),
    "GET /api/support/unread": () => ({ json: { count: 0 } }),
    "GET /api/autoapply/mailbox": () => ({ json: { connected: true } }),
    "GET /api/autoapply/profile": () => ({ json: { pick_first: true } }),
    "GET /api/autoapply/dashboard": () => ({
      json: {
        campaign: { state: "active", day: 2, days_total: 30 },
        counts: {},
        needs_input: [],
        open_invites: [],
        next_interview: null,
        review_count: waiting,
        replies: [],
        recent: [],
        usage: { applications_used: 0, applications_cap: cap },
        last_run: {},
        ...more,
      },
    }),
    "GET /api/autoapply/deck": () => ({
      json: { items: left(), total: left().length },
    }),
    "POST /api/autoapply/applications/a/choose": choose("a"),
    "POST /api/autoapply/applications/b/choose": choose("b"),
    "POST /api/autoapply/applications/a/save": () => ({ json: deck[0] }),
    "GET /api/autoapply/applications": () => ({
      json: { items: deck, next_cursor: null },
    }),
  });
}
const asked = () =>
  vi
    .mocked(fetch)
    .mock.calls.map(([u]) => new URL(String(u)))
    .filter((u) => u.pathname === "/api/autoapply/applications")
    .map((u) => u.search);

describe("choosing jobs", () => {
  it("goes through the matches one by one, and takes the last answer back", async () => {
    const calls = signedIn();
    renderApp(<App />, "/dashboard?view=new");
    const deck = within(
      await screen.findByRole("region", { name: "New matches" }),
    );
    expect(deck.getByRole("link", { name: "Designer" })).toHaveAttribute(
      "href",
      "/auto-apply/applications/a",
    );
    expect(deck.getAllByText("Fits your role, place and pay")[0]).toBeVisible();
    expect(screen.getByRole("button", { name: "For you · 2" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );

    await userEvent.dblClick(deck.getByRole("button", { name: "Apply" }));
    expect(await deck.findByRole("link", { name: "Engineer" })).toBeVisible();
    expect(deck.getByRole("status")).toHaveTextContent(
      "Added. 3 go out today, 40 waiting.",
    );
    const sent = () => calls.filter((c) => c.key.endsWith("/choose"));
    expect(sent().map((c) => c.body)).toEqual([{ choice: "apply" }]); // one press, one answer

    await userEvent.click(
      deck.getByRole("button", { name: "Undo applying to Designer" }),
    );
    expect(await deck.findByRole("link", { name: "Designer" })).toBeVisible();
    await waitFor(() =>
      expect(sent().map((c) => c.body)).toEqual([
        { choice: "apply" },
        { choice: "undo" },
      ]),
    );

    await userEvent.click(deck.getByRole("button", { name: "Pass" }));
    expect(await deck.findByRole("link", { name: "Engineer" })).toBeVisible();
    expect(sent().at(-1)?.body).toEqual({ choice: "pass" });
  });

  it("saves the job on top without answering it", async () => {
    const calls = signedIn();
    renderApp(<App />, "/dashboard?view=new");
    const save = await screen.findByRole("button", { name: "Save Designer" });
    await userEvent.click(save);
    await waitFor(() => expect(save).toHaveAttribute("aria-pressed", "true"));
    expect(calls.find((c) => c.key.endsWith("/a/save"))?.body).toEqual({
      saved: true,
    });
    expect(screen.getByRole("link", { name: "Designer" })).toBeVisible();
    expect(screen.getByRole("link", { name: "Saved jobs" })).toHaveAttribute(
      "href",
      "/saved",
    );
  });

  it("keeps the buttons in reach: what is waiting goes under the cards, not above them", async () => {
    signedIn({ waiting: 2 });
    renderApp(<App />, "/dashboard?view=new");
    const apply = await screen.findByRole("button", { name: "Apply" });
    const link = screen.getByRole("link", { name: "2 waiting for you" });
    expect(
      apply.compareDocumentPosition(link) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it.each([
    [true, "tomorrow", "Get credits", "/plans", /40 waiting. More tomorrow/],
    [false, "tomorrow", "Invite friends", "/referrals", /or now when friends/],
    [true, "credits", "Get credits", "/plans", /Carry on with credits/],
  ] as const)(
    "offers more once today's are used (payments open: %s, %s)",
    async (canPay, used_up, name, href, line) => {
      signedIn({ canPay, more: { used_up, queue: 40 } });
      renderApp(<App />, "/dashboard");
      const offer = within(
        await screen.findByRole("region", { name: "More applications" }),
      );
      expect(offer.getByRole("link", { name })).toHaveAttribute("href", href);
      expect(offer.getByText(line)).toBeVisible();
    },
  );

  it("offers nothing while more can go out today", async () => {
    signedIn({ more: { queue: 2 } });
    renderApp(<App />, "/dashboard");
    await screen.findByRole("button", { name: "For you · 2" });
    expect(screen.queryByRole("region", { name: "More applications" })).toBe(
      null,
    );
  });

  it("says when there is nothing left", async () => {
    signedIn({ deck: [] });
    renderApp(<App />, "/dashboard?view=new");
    expect(await screen.findByText("You're all caught up")).toBeVisible();
  });
});

describe("all the jobs", () => {
  it("are searched and filtered from Home, and a filter comes off with a press", async () => {
    signedIn();
    renderApp(<App />, "/dashboard");
    // what Home opens on
    const tabs = await screen.findByRole("group", { name: "Which jobs" });
    const [first, second] = within(tabs).getAllByRole("button");
    expect(first).toHaveTextContent("All jobs");
    expect(first).toHaveAttribute("aria-pressed", "true");
    expect(second).toHaveTextContent("For you");
    await userEvent.click(
      await screen.findByRole("button", { name: "Filters" }),
    );
    const sheet = within(
      await screen.findByRole("dialog", { name: "Filters" }),
    );
    const press = (name: string) =>
      userEvent.click(sheet.getByRole("button", { name }));
    await press("Remote");
    await press("Hybrid");
    await press("Sent");
    await press("Show jobs");
    expect(await screen.findByRole("list", { name: "Jobs" })).toBeVisible();
    const last = new URLSearchParams(asked().at(-1));
    expect(last.get("arrangement")).toBe("remote,hybrid");
    expect(last.get("status")).toBe("submitted,sent_email");

    await userEvent.click(screen.getByRole("button", { name: "Remove Sent" }));
    await userEvent.type(
      screen.getByRole("searchbox", { name: /Search jobs/ }),
      "figma",
    );
    await waitFor(() =>
      expect(new URLSearchParams(asked().at(-1)).get("q")).toBe("figma"),
    );
    expect(new URLSearchParams(asked().at(-1)).get("status")).toBeNull();
  });

  it("can be saved for later, and Saved lists only those", async () => {
    const calls = signedIn();
    renderApp(<App />, "/dashboard?view=all");
    const save = await screen.findByRole("button", {
      name: "Save Designer at Acme",
    });
    expect(save).toHaveAttribute("aria-pressed", "false");
    expect(screen.getAllByText("$4,500 – $6,000")).toHaveLength(2);
    await userEvent.click(save);
    expect(save).toHaveAttribute("aria-pressed", "true");
    expect(calls.find((c) => c.key.endsWith("/a/save"))?.body).toEqual({
      saved: true,
    });
    await userEvent.click(
      within(screen.getByRole("navigation", { name: "Main" })).getByRole(
        "link",
        { name: "Saved" },
      ),
    );
    await screen.findByRole("heading", { name: "Saved" });
    await waitFor(() => expect(asked().at(-1)).toBe("?saved=true"));
  });
});
