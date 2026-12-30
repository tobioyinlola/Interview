import { fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { App } from "../../app/App";
import { ME, mockApi, renderApp, stubSupportedBrowser } from "../../test-utils";

const job = (id: string, over = {}) => ({
  id,
  status: "apply_yourself",
  quick_check: true,
  posting: { title: `Designer ${id}`, company: `Acme ${id}` },
  needs_input: [],
  ...over,
});

const base = (over: Record<string, () => object>) => {
  return mockApi({
    "GET /api/me": () => ({
      json: { ...ME, onboarded: true, tour_done: true, autoapply: true },
    }),
    "GET /api/billing": () => ({ status: 404, json: {} }),
    "GET /api/notes": () => ({
      json: { role: "", content: "x", updated_at: null },
    }),
    "GET /api/companies": () => ({ json: [] }),
    "GET /api/sessions": () => ({ json: { items: [], next_cursor: null } }),
    "GET /api/autoapply/run/live": () => ({
      json: { image: "data:image/jpeg;base64,AA==", at: 77 },
    }),
    ...over,
  });
};

beforeEach(() => stubSupportedBrowser());
afterEach(() => vi.restoreAllMocks());

describe("quick checks", () => {
  it("passes on a tap on the picture, then opens the next one by itself", async () => {
    const state: Record<string, object> = {
      a1: { quick_check: false, status: "queued", code: { state: "opening" } },
      a2: { quick_check: false, status: "queued", code: { state: "opening" } },
    };
    const calls = base({
      "GET /api/autoapply/quick-checks": () => ({
        json: { items: [job("a2"), job("a1")], blocked: null },
      }),
      "GET /api/autoapply/applications/a1": () => ({
        json: job("a1", state.a1),
      }),
      "GET /api/autoapply/applications/a2": () => ({
        json: job("a2", state.a2),
      }),
      "POST /api/autoapply/applications/a1/send-with-code": () => {
        state.a1 = {
          status: "sending",
          code: { state: "opening" },
          check_until: "2099-01-01T00:00:00Z",
        };
        return { json: job("a1") };
      },
      "POST /api/autoapply/applications/a2/send-with-code": () => ({
        json: job("a2"),
      }),
      "POST /api/autoapply/applications/a1/tap": () => {
        state.a1 = { status: "submitted", code: null };
        return { json: { status: "ok" } };
      },
    });
    renderApp(<App />, "/checks?job=a1"); // the one they came for goes first
    await userEvent.click(await screen.findByRole("button", { name: "Start" }));
    const check = await screen.findByRole("button", { name: /The check on/ });
    check.getBoundingClientRect = () => new DOMRect(10, 20, 200, 100);
    fireEvent.click(check, { clientX: 60, clientY: 95, detail: 1 });
    await waitFor(() => {
      const tap = calls.find((c) => c.key.endsWith("/a1/tap"));
      expect(tap?.body).toMatchObject({ x: 0.25, y: 0.75, at: 77 });
    });
    expect(
      await screen.findByText("Sent", {}, { timeout: 4000 }),
    ).toBeVisible();
    expect(
      await screen.findByText("Designer a2", {}, { timeout: 5000 }),
    ).toBeVisible();
    expect(
      calls.filter((c) => c.key.endsWith("/a2/send-with-code")),
    ).toHaveLength(1);
  }, 15_000);

  it("shows the code that was found, to send on with one tap", async () => {
    const calls = base({
      "GET /api/autoapply/quick-checks": () => ({
        json: { items: [job("a1")], blocked: null },
      }),
      "GET /api/autoapply/applications/a1": () => ({
        json: job("a1", {
          status: "sending",
          code: { state: "found", code: "kQ7xZbT2", length: 8 },
        }),
      }),
      "POST /api/autoapply/applications/a1/send-with-code": () => ({
        json: job("a1"),
      }),
      "POST /api/autoapply/applications/a1/code": () => ({
        json: { status: "ok" },
      }),
    });
    renderApp(<App />, "/checks");
    await userEvent.click(await screen.findByRole("button", { name: "Start" }));
    await userEvent.click(
      await screen.findByRole("button", { name: "Send my application" }),
    );
    expect(calls.find((c) => c.key.endsWith("/a1/code"))?.body).toEqual({
      code: "kQ7xZbT2",
    });
  });

  it("offers another try when it was not passed, and says when none can start", async () => {
    let blocked: string | null = null;
    base({
      "GET /api/autoapply/quick-checks": () => ({
        json: { items: [job("a1")], blocked },
      }),
      "GET /api/autoapply/applications/a1": () => ({ json: job("a1") }),
      "POST /api/autoapply/applications/a1/send-with-code": () => ({
        json: job("a1"),
      }),
    });
    const { unmount } = renderApp(<App />, "/checks");
    await userEvent.click(await screen.findByRole("button", { name: "Start" }));
    expect(
      await screen.findByRole("button", { name: "Try again" }),
    ).toBeVisible();
    unmount();
    blocked = "Today's applications are used.";
    renderApp(<App />, "/checks");
    expect(await screen.findByText(blocked)).toBeVisible();
    expect(screen.queryByRole("button", { name: "Start" })).toBeNull();
  });

  it("can be started when today is full, and says it counts as tomorrow's", async () => {
    base({
      "GET /api/autoapply/quick-checks": () => ({
        json: { items: [job("a1")], blocked: null, uses_tomorrow: true },
      }),
    });
    renderApp(<App />, "/checks");
    expect(await screen.findByText(/count as tomorrow's/)).toBeVisible();
    expect(screen.getByRole("button", { name: "Start" })).toBeEnabled();
  });

  it("lists what only their own browser can send, with a way to each", async () => {
    base({
      "GET /api/autoapply/quick-checks": () => ({
        json: { items: [], by_hand: [job("a1", { by_hand: true })] },
      }),
    });
    renderApp(<App />, "/checks");
    const open = await screen.findByRole("link", {
      name: "Open Designer a1 at Acme a1",
    });
    expect(open).toHaveAttribute("href", "/auto-apply/applications/a1");
    expect(screen.queryByRole("button", { name: "Start" })).toBeNull();
    expect(screen.queryByText(/Nothing is waiting/)).toBeNull();
  });
});
