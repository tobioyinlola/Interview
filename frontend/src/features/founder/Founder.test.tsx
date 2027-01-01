import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { App } from "../../app/App";
import {
  ME,
  UNAUTH,
  mockApi,
  renderApp,
  stubSupportedBrowser,
} from "../../test-utils";
import { isWaiting, saveStart } from "./start";

const DRAFT = {
  id: "d1",
  startup: "Acme",
  website: "https://acme.io",
  one_liner: "Payments for marketplaces",
  country: "United States",
  opening: "Product Manager",
  opening_url: "https://acme.io/pm",
  why: ["They list a Product Manager opening."],
  to: "Grace Hopper, CEO",
  subject: "Product Manager for Acme",
  body: "Hi Grace,\n\nHello.",
  status: "drafted",
  reason: null,
};
const EMPTY = {
  has_cv: true,
  role: "",
  mailbox: "me@example.com",
  draft: null as null | typeof DRAFT,
  next_at: null as null | string,
  drafts_left: 5,
  sent: [] as unknown[],
};
const SENT = {
  id: "s1",
  startup: "Acme",
  website: "https://acme.io",
  to: "Grace Hopper, CEO",
  address: "grace@acme.io",
  subject: "Hello",
  body: "Hi Grace",
  sent_at: "2026-12-24T09:00:00Z",
  state: "replied",
  replied_at: "2026-12-25T09:00:00Z",
};
const me = { ...ME, onboarded: true, tour_done: true, founder_intro: true };
const mailbox = {
  connected: false,
  can_connect: true,
  smtp_providers: [],
  status: null,
  address: null,
};
const shell = {
  "GET /api/me": () => ({ json: me }),
  "GET /api/support/unread": () => ({ json: { count: 0 } }),
  "GET /api/autoapply/mailbox": () => ({ json: mailbox }),
  "GET /api/billing": () => ({ json: {} }),
};

afterEach(() => localStorage.clear());

describe("the public page", () => {
  const preview = (open: boolean) => () => ({
    json: {
      open,
      label: "over 1,000",
      matches: [
        {
          name: "Acme",
          one_liner: "Payments for marketplaces",
          country: null,
          opening: "Product Manager",
          hiring: true,
        },
      ],
    },
  });

  it("shows real startups for a role in any browser, then signs up remembering it", async () => {
    mockApi({
      "GET /api/me": () => UNAUTH,
      "GET /api/intro/preview": preview(true),
      "GET /api/auth/providers": () => ({ json: { google: false } }),
    });
    renderApp(<App />, "/founders");
    await screen.findByText(/over 1,000 startups/);
    expect(screen.queryByText("Acme")).toBeNull(); // nothing until they say a role
    await userEvent.type(screen.getByLabelText("Role you want"), "Product");
    expect(await screen.findByText("Acme")).toBeInTheDocument();
    await userEvent.click(screen.getByLabelText("United Kingdom"));
    await userEvent.click(
      screen.getByRole("button", { name: "Write my message" }),
    );
    // jsdom is not desktop Chrome: signing up must still work for this
    await screen.findByRole("heading", { name: "Create your account" });
    expect(isWaiting()).toBe(true);
    expect(JSON.parse(localStorage.getItem("im-founder")!)).toMatchObject({
      role: "Product",
      region: "uk",
    });
  });

  it("before it is open, says so and offers what is open today", async () => {
    mockApi({
      "GET /api/me": () => UNAUTH,
      "GET /api/intro/preview": preview(false),
    });
    renderApp(<App />, "/founders");
    await userEvent.type(screen.getByLabelText("Role you want"), "Nurse");
    expect(await screen.findByText(/opens soon/)).toBeInTheDocument();
    await userEvent.click(
      await screen.findByRole("button", { name: "Get started for free" }),
    );
    await screen.findByRole("heading", { name: "Create your account" });
    expect(isWaiting()).toBe(false); // they came for jobs, not for this
    expect(screen.getByText(/we look for Nurse jobs/)).toBeInTheDocument();
  });
});

describe("getting there", () => {
  it("takes someone who signed up for it straight there, before the welcome questions", async () => {
    saveStart({ role: "Nurse", region: "" });
    mockApi({
      ...shell,
      "GET /api/me": () => ({ json: { ...me, onboarded: false } }),
      "GET /api/intro": () => ({ json: EMPTY }),
    });
    renderApp(<App />, "/dashboard"); // an unsupported browser, as on a phone
    expect(await screen.findByLabelText("Role you want")).toHaveValue("Nurse");
    expect(screen.queryByText(/isn't supported/i)).toBeNull();
    await waitFor(() => expect(isWaiting()).toBe(false)); // only the first time
  });

  it("says so when it is not open for them", async () => {
    stubSupportedBrowser();
    mockApi({
      ...shell,
      "GET /api/intro": () => ({
        status: 403,
        json: { error: { code: "intro_not_open", message: "x" } },
      }),
    });
    renderApp(<App />, "/founder");
    expect(await screen.findByText(/isn't open yet/)).toBeInTheDocument();
  });
});

describe("the introduction", () => {
  beforeEach(() => stubSupportedBrowser());

  it("needs a CV and a role, then writes the message", async () => {
    let now = { ...EMPTY, has_cv: false };
    const calls = mockApi({
      ...shell,
      "GET /api/intro": () => ({ json: now }),
      "POST /api/notes/cv": () => {
        now = { ...EMPTY };
        return { json: { content: "cv", role: "" } };
      },
      "POST /api/intro/draft": () => ({ json: { ...EMPTY, draft: DRAFT } }),
    });
    renderApp(<App />, "/founder");
    await userEvent.type(
      await screen.findByLabelText("Role you want"),
      "Product Manager",
    );
    const go = screen.getByRole("button", { name: "Write my message" });
    expect(go).toBeDisabled();
    await userEvent.upload(
      screen.getByLabelText("CV file"),
      new File(["x"], "cv.pdf", { type: "application/pdf" }),
    );
    await waitFor(() => expect(go).toBeEnabled());
    await userEvent.click(go);
    expect(await screen.findByText("Grace Hopper, CEO")).toBeInTheDocument();
    expect(calls.find((c) => c.key.endsWith("/draft"))?.body).toEqual({
      role: "Product Manager",
      regions: [],
      another: false,
    });
  });

  it("sends the person's own wording, then says when the next one opens", async () => {
    const calls = mockApi({
      ...shell,
      "GET /api/intro": () => ({ json: { ...EMPTY, draft: DRAFT } }),
      "POST /api/intro/d1/send": () => ({
        json: { ...EMPTY, next_at: "2026-12-31T09:00:00Z", sent: [SENT] },
      }),
    });
    renderApp(<App />, "/founder");
    const box = await screen.findByLabelText("Message");
    await userEvent.clear(box);
    await userEvent.type(box, "Mine");
    await userEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(await screen.findByText(/next one opens/)).toHaveTextContent("31");
    expect(screen.getByText("Replied")).toBeInTheDocument();
    expect(calls.find((c) => c.key.endsWith("/send"))?.body).toEqual({
      subject: DRAFT.subject,
      body: "Mine",
    });
  });

  it("saves the wording before leaving to connect Gmail", async () => {
    const calls = mockApi({
      ...shell,
      "GET /api/intro": () => ({
        json: { ...EMPTY, mailbox: null, draft: DRAFT },
      }),
      "PUT /api/intro/d1": () => ({
        json: { ...EMPTY, mailbox: null, draft: DRAFT },
      }),
      "POST /api/autoapply/mailbox/connect": () => ({
        json: { connected: true, url: null },
      }),
    });
    renderApp(<App />, "/founder?mailbox=failed");
    expect(await screen.findByText(/Gmail wasn't connected/)).toBeVisible();
    expect(screen.queryByRole("button", { name: "Send" })).toBeNull();
    await userEvent.click(
      screen.getByRole("button", { name: "Connect Gmail to send" }),
    );
    await waitFor(() =>
      expect(calls.some((c) => c.key.endsWith("/connect"))).toBe(true),
    );
    const order = calls.map((c) => c.key);
    expect(order.indexOf("PUT /api/intro/d1")).toBeLessThan(
      order.indexOf("POST /api/autoapply/mailbox/connect"),
    );
    expect(calls.find((c) => c.key.endsWith("/connect"))?.body).toEqual({
      back: "founder",
    });
  });

  it("offers someone else, or keeping this one", async () => {
    const calls = mockApi({
      ...shell,
      "GET /api/intro": () => ({
        json: { ...EMPTY, role: "Nurse", draft: DRAFT },
      }),
      "POST /api/intro/draft": () => ({
        json: { ...EMPTY, draft: { ...DRAFT, id: "d2", startup: "Beta" } },
      }),
    });
    renderApp(<App />, "/founder");
    const other = { name: "Someone else" };
    await userEvent.click(await screen.findByRole("button", other));
    await userEvent.click(screen.getByRole("button", { name: /Keep this/ }));
    await userEvent.click(screen.getByRole("button", other));
    await userEvent.click(
      screen.getByRole("button", { name: "Write my message" }),
    );
    expect(await screen.findByText("Beta")).toBeInTheDocument();
    expect(calls.find((c) => c.key.endsWith("/draft"))?.body).toMatchObject({
      another: true,
    });
  });
});
