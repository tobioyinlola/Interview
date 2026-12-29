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
  HTMLDialogElement.prototype.showModal ??= function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close ??= function () {
    this.open = false;
  };
});
afterEach(() => vi.restoreAllMocks());

const job = (over: object) => ({
  id: "a",
  status: "apply_yourself",
  posting: {
    id: "p",
    company: "Acme",
    title: "Designer",
    source: "x",
    application_url: null,
  },
  needs_input: [],
  score: 1,
  match: {},
  history: [],
  attempts: [],
  package: null,
  created_at: "2026-12-01T10:00:00Z",
  updated_at: "2026-12-01T10:00:00Z",
  ...over,
});
const api = (over: object) =>
  mockApi({
    "GET /api/me": () => ({
      json: { ...ME, onboarded: true, tour_done: true, autoapply: true },
    }),
    "GET /api/billing": () => ({
      json: { ...BILLING, payments_enabled: true },
    }),
    "GET /api/autoapply/profile": () => ({ json: { pick_first: true } }),
    ...over,
  });

describe("a job's link once today's applications are used", () => {
  it("is locked, and says how it opens", async () => {
    api({
      "GET /api/autoapply/applications/a": () => ({
        json: job({ locked: "tomorrow" }),
      }),
    });
    renderApp(<App />, "/auto-apply/applications/a");
    const box = within(
      await screen.findByRole("region", { name: "Job link locked" }),
    );
    expect(
      await box.findByText("Opens tomorrow, or get credits to open it now."),
    ).toBeVisible();
    expect(box.getByRole("link", { name: "Get credits" })).toHaveAttribute(
      "href",
      "/plans",
    );
    expect(screen.queryByRole("link", { name: /Open the/ })).toBeNull();
  });
});

describe("a link from an email", () => {
  it("opens the question itself, also after signing in", async () => {
    let inside = false;
    api({
      "GET /api/me": () =>
        inside
          ? {
              json: {
                ...ME,
                onboarded: true,
                tour_done: true,
                autoapply: true,
              },
            }
          : { status: 401, json: { error: { code: "x", message: "x" } } },
      "GET /api/auth/providers": () => ({
        json: { google: false, password: true },
      }),
      "POST /api/auth/login": () => {
        inside = true;
        return { json: { status: "ok" } };
      },
      "GET /api/autoapply/gaps": () => ({
        json: {
          questions: [
            {
              key: "k",
              question: "Do you own a drone?",
              help: "",
              control: "yesno",
              options: [],
              jobs: 2,
              unlocks: 2,
              companies: [],
            },
          ],
          unlocks: 2,
          waiting: 2,
          more: 0,
        },
      }),
    });
    renderApp(<App />, "/questions");
    await userEvent.type(
      await screen.findByLabelText(/Email/),
      "ada@example.com",
    );
    await userEvent.type(screen.getByLabelText("Password"), "a-Long-passw0rd");
    await userEvent.click(screen.getByRole("button", { name: /^Sign in/ }));
    await waitFor(() =>
      expect(screen.getByText("Do you own a drone?")).toBeVisible(),
    );
  });
});
