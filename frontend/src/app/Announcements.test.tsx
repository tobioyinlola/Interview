import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { ME, mockApi, renderApp, stubSupportedBrowser } from "../test-utils";
import { App } from "./App";

beforeEach(() => {
  stubSupportedBrowser();
  sessionStorage.clear();
});
afterEach(() => vi.restoreAllMocks());

const note = {
  id: "a1",
  title: "Auto-Apply now covers Africa",
  body: "Turn on Africa in your search preferences.",
  kind: "success",
  cta_label: "Open settings",
  cta_url: "/settings",
  dismissible: true,
  ends_at: null,
};

const signedIn = (items: object[], extra: Record<string, () => object> = {}) =>
  mockApi({
    "GET /api/me": () => ({ json: { ...ME, onboarded: true } }),
    "GET /api/notes": () => ({
      json: { role: "", content: "", updated_at: null },
    }),
    "GET /api/companies": () => ({ json: [] }),
    "GET /api/sessions": () => ({ json: { items: [], next_cursor: null } }),
    "GET /api/announcements/active": () => ({ json: { items } }),
    "POST /api/announcements/a1/seen": () => ({ status: 204 }),
    "POST /api/announcements/a1/click": () => ({ status: 204 }),
    "POST /api/announcements/a1/dismiss": () => ({ status: 204 }),
    ...extra,
  });

describe("in-app announcements", () => {
  it("shows what the team published, and counts it as seen once", async () => {
    const calls = signedIn([note]);
    renderApp(<App />, "/dashboard");
    expect(
      await screen.findByText("Auto-Apply now covers Africa"),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Turn on Africa in your search preferences."),
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(
        calls.filter((c) => c.key === "POST /api/announcements/a1/seen"),
      ).toHaveLength(1),
    );
    // it asks for this device's notices
    expect(calls.some((c) => c.key === "GET /api/announcements/active")).toBe(
      true,
    );
  });

  it("shows nothing when there is nothing to show", async () => {
    signedIn([]);
    renderApp(<App />, "/dashboard");
    await screen.findByRole("navigation", { name: "Main" });
    expect(screen.queryByRole("status", { name: "Announcement" })).toBeNull();
  });

  it("closing it tells the server and removes it", async () => {
    const calls = signedIn([note]);
    renderApp(<App />, "/dashboard");
    await userEvent.click(
      await screen.findByRole("button", { name: "Close this announcement" }),
    );
    expect(screen.queryByText("Auto-Apply now covers Africa")).toBeNull();
    await waitFor(() =>
      expect(
        calls.some((c) => c.key === "POST /api/announcements/a1/dismiss"),
      ).toBe(true),
    );
  });

  it("its button is counted and takes the person to the page", async () => {
    const calls = signedIn([note]);
    renderApp(<App />, "/dashboard");
    await userEvent.click(
      await screen.findByRole("button", { name: "Open settings" }),
    );
    await waitFor(() =>
      expect(
        calls.some((c) => c.key === "POST /api/announcements/a1/click"),
      ).toBe(true),
    );
    expect(
      await screen.findByRole("heading", { name: /settings/i }),
    ).toBeInTheDocument();
  });

  it("cannot be closed when the team made it permanent", async () => {
    signedIn([{ ...note, dismissible: false }]);
    renderApp(<App />, "/dashboard");
    await screen.findByText("Auto-Apply now covers Africa");
    expect(
      screen.queryByRole("button", { name: "Close this announcement" }),
    ).toBeNull();
  });
});
