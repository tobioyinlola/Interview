import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { App } from "../../app/App";
import { ME, mockApi, renderApp, stubSupportedBrowser } from "../../test-utils";

beforeEach(() => stubSupportedBrowser());
afterEach(() => vi.restoreAllMocks());

const row = (id: string, over = {}) => ({
  id,
  started_at: "2026-11-16T10:00:00Z",
  ended_at: "2026-11-16T10:12:30Z",
  duration_seconds: 750,
  status: "ended",
  company_id: "c1",
  company_name: "Acme",
  question_count: 3,
  ...over,
});
const me = { "GET /api/me": () => ({ json: ME }) };

describe("SessionsPage (FR-35)", () => {
  it("lists past sessions with date, length, company and question count", async () => {
    mockApi({
      ...me,
      "GET /api/sessions": () => ({
        json: {
          items: [
            row("s1"),
            row("s2", {
              company_name: null,
              duration_seconds: null,
              ended_at: null,
              question_count: 1,
            }),
          ],
          next_cursor: null,
        },
      }),
    });
    renderApp(<App />, "/sessions");
    // within the page, not the sidebar navigation that wraps every signed-in page
    const rows = await waitFor(() => {
      const found = within(screen.getByRole("main"))
        .getAllByRole("listitem")
        .filter((i) => i.textContent?.includes("question"));
      expect(found).toHaveLength(2);
      return found;
    });
    expect(rows[0]).toHaveTextContent("Acme · 12 min 30 s · 3 questions");
    expect(rows[1]).toHaveTextContent("No company · in progress · 1 question");
    expect(within(rows[0]).getByRole("link")).toHaveAttribute(
      "href",
      "/sessions/s1",
    );
  });

  it("explains the empty state", async () => {
    mockApi({
      ...me,
      "GET /api/sessions": () => ({ json: { items: [], next_cursor: null } }),
    });
    renderApp(<App />, "/sessions");
    expect(await screen.findByText(/No sessions yet/)).toBeInTheDocument();
  });

  it("loads more pages with the cursor", async () => {
    const urls: string[] = [];
    mockApi({
      ...me,
      "GET /api/sessions": () => ({
        json: { items: [row("s1")], next_cursor: "CURSOR1" },
      }),
    });
    const base = globalThis.fetch as unknown as (
      u: string,
      i?: RequestInit,
    ) => Promise<Response>;
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
      urls.push(url);
      if (url.includes("cursor=CURSOR1")) {
        return new Response(
          JSON.stringify({
            items: [row("s2", { started_at: "2026-11-15T09:00:00Z" })],
            next_cursor: null,
          }),
        );
      }
      return base(url, init);
    });
    renderApp(<App />, "/sessions");
    await userEvent.click(
      await screen.findByRole("button", { name: "Load more" }),
    );
    await waitFor(() =>
      expect(
        screen.getAllByRole("link", { name: /2026|Nov/ }).length,
      ).toBeGreaterThanOrEqual(2),
    );
    expect(urls.some((u) => u.includes("cursor=CURSOR1"))).toBe(true);
    expect(screen.queryByRole("button", { name: "Load more" })).toBeNull(); // last page
  });

  it("deletes a session after confirmation", async () => {
    let items = [row("s1")];
    const calls = mockApi({
      ...me,
      "GET /api/sessions": () => ({ json: { items, next_cursor: null } }),
      "DELETE /api/sessions/s1": () => {
        items = [];
        return { json: { status: "ok" } };
      },
    });
    renderApp(<App />, "/sessions");
    await userEvent.click(
      await screen.findByRole("button", { name: /Delete session from/ }),
    );
    expect(calls.some((c) => c.key.startsWith("DELETE"))).toBe(false);
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await userEvent.click(
      screen.getByRole("button", { name: /Delete session from/ }),
    );
    await userEvent.click(screen.getByRole("button", { name: "Yes, delete" }));
    expect(await screen.findByText(/No sessions yet/)).toBeInTheDocument();
  });
});

const base = (over: Record<string, () => object> = {}) => ({
  ...me,
  "GET /api/notes": () => ({
    json: { role: "PM", content: "Led a launch.", updated_at: "x" },
  }),
  "GET /api/sessions": () => ({ json: { items: [], next_cursor: null } }),
  ...over,
});
const card = () => screen.findByRole("region", { name: "Readiness" });

describe("readiness and the summary, beside the list", () => {
  it("tells a new user what to do next", async () => {
    mockApi(
      base({
        "GET /api/notes": () => ({
          json: { role: "", content: "", updated_at: null },
        }),
      }),
    );
    renderApp(<App />, "/sessions");
    const c = within(await card());
    expect(c.getAllByText("Not done:").length).toBeGreaterThanOrEqual(1); // the CV
    expect(c.getByRole("link", { name: "Upload your CV" })).toHaveAttribute(
      "href",
      "/settings/cv",
    );
    // one clear path: no chart or zero tiles yet
    await waitFor(() =>
      expect(screen.queryByText("Interview summary")).toBeNull(),
    );
  });

  it("ticks the CV and the browser", async () => {
    mockApi(base());
    renderApp(<App />, "/sessions");
    const c = within(await card());
    expect(c.getByText(/CV uploaded/)).toBeInTheDocument();
    await waitFor(() =>
      expect(c.queryByRole("link", { name: "Upload your CV" })).toBeNull(),
    );
    expect(c.getByText("Browser can share tab audio")).toBeInTheDocument();
    expect(c.queryByText(/Partner consent/)).toBeNull(); // agreed at sign-up, not a step
    expect(c.getByRole("link", { name: "Start interview" })).toHaveAttribute(
      "href",
      "/session/new",
    );
  });

  it("summarises the user's own sessions in the stat cards", async () => {
    const item = (id: string, q: number, secs: number) => ({
      id,
      started_at: "2026-11-16T10:00:00Z",
      ended_at: "x",
      duration_seconds: secs,
      status: "ended",
      company_id: null,
      company_name: null,
      question_count: q,
    });
    mockApi(
      base({
        "GET /api/sessions": () => ({
          json: {
            items: [item("a", 3, 600), item("b", 4, 1200)],
            next_cursor: null,
          },
        }),
      }),
    );
    renderApp(<App />, "/sessions");
    const stat = async (hint: string, value: string) =>
      waitFor(() =>
        expect(
          within(screen.getByText(hint).parentElement!).getByText(value),
        ).toBeInTheDocument(),
      );
    await stat("In total", "2");
    await stat("Questions answered", "7");
    await stat("Across your sessions", "30 min");
  });
});

describe("inside the desktop app", () => {
  afterEach(() => {
    delete window.interviewMeetDesktop;
  });

  it("says the app listens to the computer's audio, not a browser tab", async () => {
    window.interviewMeetDesktop = {
      isDesktop: true,
      platform: "darwin",
      systemAudio: true,
    };
    mockApi(base());
    renderApp(<App />, "/sessions");
    expect(
      await screen.findByText("App can listen to your computer's audio"),
    ).toBeInTheDocument();
    expect(screen.queryByText("Browser can share tab audio")).toBeNull();
  });
});
