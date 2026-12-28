import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { App } from "../../../app/App";
import { mockApi, renderApp, stubSupportedBrowser } from "../../../test-utils";

beforeEach(() => stubSupportedBrowser());
afterEach(() => vi.restoreAllMocks());

const E = "/api/admin/marketing/emails";
const stage = {
  key: "no_cv",
  label: "No CV yet",
  when: "days after joining",
  days: 3,
  subject: "Your CV is the only thing missing",
  preheader: "Upload it once",
  heading: "Add your CV",
  body: "Hi {first_name},\n\nUpload it.",
  cta_label: "Upload my CV",
  cta_url: "/auto-apply",
};
const campaign = (over: object = {}) => ({
  id: "c1",
  name: "Spring news",
  stage: null,
  after_days: null,
  segment_id: null,
  subject: "News",
  preheader: "",
  heading: "Hello",
  body: "Words",
  cta_label: null,
  cta_url: null,
  status: "done",
  audience_label: "Everyone",
  audience: 40,
  problem: null,
  send_at: null,
  started_at: "2026-12-01T10:00:00Z",
  finished_at: "2026-12-01T10:05:00Z",
  updated_at: "2026-12-01T10:05:00Z",
  sent: 40,
  failed: 0,
  clicked: 10,
  unsubscribed: 1,
  ...over,
});
const staff = (items: object[], routes: Record<string, () => object> = {}) =>
  mockApi({
    "GET /api/admin/auth/me": () => ({
      json: { email: "boss@example.com", full_name: null },
    }),
    [`GET ${E}`]: () => ({
      json: {
        items,
        stages: [stage],
        sent_today: 12,
        daily_cap: 80,
        subscribed: 2,
        ready: true,
      },
    }),
    "GET /api/admin/marketing/segments": () => ({
      json: { total_people: 40, segments: [] },
    }),
    [`POST ${E}/preview`]: () => ({
      json: {
        subject: "Ada, news",
        html: "<p>Hello</p>",
        text: "",
        audience: 7,
      },
    }),
    [`POST ${E}`]: () => ({ json: campaign({ id: "new", status: "draft" }) }),
    [`POST ${E}/new/test`]: () => ({ json: { to: "boss@example.com" } }),
    [`POST ${E}/new/start`]: () => ({ json: campaign({ id: "new" }) }),
    ...routes,
  });
const open = () => renderApp(<App />, "/admin/marketing/emails");

describe("email campaigns", () => {
  it("shows what each one did and how much of today is used", async () => {
    staff([campaign()], {
      [`GET ${E}/c1/people`]: () => ({
        json: [
          {
            email: "a@x.com",
            status: "sent",
            sent_at: "2026-12-01T10:00:00Z",
            clicked: true,
            unsubscribed: false,
          },
        ],
      }),
    });
    open();
    expect(await screen.findByText("Spring news")).toBeInTheDocument();
    expect(screen.getByText("10 (25%)")).toBeInTheDocument();
    expect(screen.getByText(/12 of 80 marketing emails/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Who got it" }));
    expect(await screen.findByText("a@x.com")).toBeInTheDocument();
  });

  it("writes one beside its preview, tests it, and asks before sending", async () => {
    const calls = staff([]);
    open();
    await userEvent.click(
      await screen.findByRole("button", { name: "New email" }),
    );
    expect(screen.getByText(/Add a subject, a headline/)).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText("Subject"), "News");
    await userEvent.type(screen.getByLabelText("Headline"), "Hello");
    const frame = await screen.findByTitle("How the email looks");
    expect(frame).toHaveAttribute("sandbox", "");
    expect(
      await screen.findByText(/7 people would get it/),
    ).toBeInTheDocument();
    await userEvent.click(
      screen.getByRole("button", { name: "Send me a test" }),
    );
    expect(
      await screen.findByText("Test sent to boss@example.com."),
    ).toBeInTheDocument();
    const started = () => calls.filter((c) => c.key.endsWith("/start"));
    await userEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(started()).toHaveLength(0);
    await userEvent.click(screen.getByRole("button", { name: "Yes, send" }));
    await waitFor(() => expect(started()).toHaveLength(1));
    // the test had already saved it: it is not saved a second time
    expect(calls.filter((c) => c.key === `POST ${E}`)).toHaveLength(1);
  });

  it("starts a stage from ready words", async () => {
    const calls = staff([]);
    open();
    await userEvent.click(
      await screen.findByRole("button", { name: "Set up No CV yet" }),
    );
    const form = within(screen.getByRole("form", { name: "New email" }));
    expect(form.getByLabelText("Subject")).toHaveValue(stage.subject);
    expect(form.getByLabelText("Number of days after joining")).toHaveValue(3);
    expect(form.queryByText("Right away")).toBeNull();
    await userEvent.click(form.getByRole("button", { name: "Switch on" }));
    await userEvent.click(form.getByRole("button", { name: "Yes, switch on" }));
    await waitFor(() =>
      expect(calls.find((c) => c.key === `POST ${E}`)?.body).toMatchObject({
        stage: "no_cv",
        after_days: 3,
      }),
    );
  });
});
