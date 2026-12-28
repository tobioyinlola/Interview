import { mic, server, storage } from "./setup";

import { QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import type { ReactElement } from "react";
import { Alert } from "react-native";

import { client } from "@/lib/data";
import { resample } from "@/lib/listen";
import { saveToken } from "@/lib/session";

const mockRouter = {
  push: jest.fn(),
  replace: jest.fn(),
  dismissTo: jest.fn(),
  back: jest.fn(),
};
let mockParams: Record<string, string> = {};
jest.mock("expo-router", () => ({
  useRouter: () => mockRouter,
  useLocalSearchParams: () => mockParams,
  Stack: {
    Screen: ({ options }: { options: { headerRight?: () => unknown } }) =>
      options.headerRight?.() ?? null,
  },
}));

import Auth from "@/app/auth";
import CompanyScreen from "@/app/company/[id]";
import Email from "@/app/email";
import NewInterview from "@/app/interview/new";
import Interviews from "@/app/interviews";
import LiveScreen from "@/app/live/[id]";
import Review from "@/app/session/[id]";
import Startups from "@/app/(tabs)/startups";
import { openGmail } from "@/lib/browser";

const show = (ui: ReactElement) =>
  render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);

const sockets: { sent: unknown[]; closed: boolean; say: (m: object) => void }[] = [];
class Socket {
  static OPEN = 1;
  readyState = 1;
  onopen?: () => void;
  onmessage?: (e: { data: string }) => void;
  onclose?: (e: object) => void;
  me = {
    sent: [] as unknown[],
    closed: false,
    say: (m: object) => this.onmessage?.({ data: JSON.stringify(m) }),
  };
  constructor() {
    sockets.push(this.me);
    setTimeout(() => this.onopen?.(), 0);
  }
  send(x: unknown) {
    this.me.sent.push(x);
  }
  close() {
    this.me.closed = true;
  }
}

const BILLING = { sessions_free: false, sessions_available: 1 };
const LIVE = "/api/sessions/s1";
const sse = (event: string, data: object) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;

beforeEach(async () => {
  client.setDefaultOptions({ queries: { retry: false } });
  client.clear();
  storage.clear();
  await saveToken("tok");
  jest.clearAllMocks();
  sockets.length = 0;
  mic.granted = true;
  mic.on = false;
  global.WebSocket = Socket as never;
});
afterEach(() => client.clear());

it("starts a real interview with live help only once they say who allowed it", async () => {
  mockParams = {};
  const calls = server({
    "GET /api/notes": () => ({ json: { content: "My CV", role: "Designer" } }),
    "GET /api/companies": () => ({
      json: [{ id: "c1", name: "Acme", job_status: "ready", last_researched_at: null }],
    }),
    "GET /api/billing": () => ({ json: BILLING }),
    "POST /api/sessions": () => ({ json: { session_id: "s1", sample_rate: 24000 } }),
  });
  await show(<NewInterview />);
  await fireEvent.press(await screen.findByText("Acme"));
  await fireEvent.press(screen.getByText("Technical"));
  await fireEvent.press(screen.getByText("Allowed help"));
  const start = () => screen.getByRole("button", { name: "Start" });
  expect(start()).toBeDisabled();
  await fireEvent(screen.getByLabelText("They told me I may use it"), "valueChange", true);
  expect(start()).toBeDisabled();
  await fireEvent.changeText(screen.getByLabelText("Who said so, and how?"), "Jo, by email");
  await fireEvent.press(start());
  await waitFor(() => expect(mockRouter.replace).toHaveBeenCalled());
  const sent = calls.find((x) => x.key === "POST /api/sessions")!;
  expect(sent.headers["idempotency-key"]).toMatch(/^[0-9a-f-]{36}$/);
  expect(sent.body).toEqual({
    company_id: "c1",
    role: "Designer",
    mode: "assisted",
    kind: "technical",
    code_language: "python",
    tech_stack: [],
    tech_level: "",
    assist_authorized: true,
    assist_authorized_by: "Jo, by email",
  });
  expect(screen.getByText(/Everyone on the call must know/)).toBeTruthy();
});

it("asks for interviews when they are not switched on yet", async () => {
  mockParams = {};
  let access = "none";
  const calls = server({
    "GET /api/me": () => ({ json: { id: "u1", email: "a@b.com", interview_access: access } }),
    "POST /api/interviews/request": () => {
      access = "requested";
      return { json: { access } };
    },
  });
  await show(<NewInterview />);
  await fireEvent.press(await screen.findByRole("button", { name: "Request an interview" }));
  expect(await screen.findByText("Your request is in")).toBeTruthy();
  expect(calls.filter((x) => x.key === "POST /api/interviews/request")).toHaveLength(1);
  expect(screen.queryByRole("button", { name: "Start" })).toBeNull();
});

it("listens, answers what was asked, and stops the microphone when it ends", async () => {
  mockParams = { id: "s1", rate: "24000", mode: "mock", sound: "mic" };
  jest.spyOn(Alert, "alert").mockImplementation((_t, _b, buttons) => buttons?.[1].onPress?.());
  const calls = server({
    [`POST ${LIVE}/audio-token`]: () => ({ json: { audio_token: "once" } }),
    [`POST ${LIVE}/end`]: () => ({ json: {} }),
    [`POST ${LIVE}/suggest`]: () => ({
      stream: [
        sse("delta", { text: "TYPE: story\nANSWER: I led the launch" }),
        sse("delta", { text: " at Acme.\nSOURCES: note" }),
        sse("done", { suggestion_id: "g1", grounding_flags: [] }),
      ],
    }),
    "POST /api/suggestions/g1/feedback": () => ({ json: {} }),
  });
  await show(<LiveScreen />);
  expect(screen.getByLabelText("Assistant status")).toBeTruthy();
  await fireEvent.press(screen.getByText("Start listening"));
  await waitFor(() => expect(sockets).toHaveLength(1));
  await waitFor(() => expect(sockets[0].sent).toHaveLength(1));
  expect(sockets[0].sent[0]).toContain("once"); // never in the address
  await act(async () => sockets[0].say({ type: "ready", sample_rate: 24000 }));
  await act(async () => mic.heard!({ data: new Int16Array(2400).buffer, sampleRate: 24000 }));
  expect(sockets[0].sent).toHaveLength(2);

  await fireEvent.changeText(screen.getByLabelText("Type a question"), "Tell me about a launch");
  await fireEvent.press(screen.getByLabelText("Ask"));
  expect(await screen.findByText("I led the launch at Acme.")).toBeTruthy(); // no headings, no sources
  await fireEvent.press(await screen.findByLabelText("Useful"));
  await waitFor(() =>
    expect(calls.find((x) => x.key.includes("feedback"))?.body).toEqual({ value: "up" }),
  );
  const asked = calls.find((x) => x.key.endsWith("/suggest"))!;
  expect(asked.headers.authorization).toBe("Bearer tok");

  await fireEvent.press(screen.getByText("End"));
  await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledWith("/session/s1"));
  expect(mic.on).toBe(false);
  expect(sockets[0].closed).toBe(true);
});

it("never opens the microphone for a screen that has already closed", async () => {
  mockParams = { id: "s1", mode: "mock" };
  server({});
  const view = await show(<LiveScreen />);
  await fireEvent.press(screen.getByText("Start listening"));
  await view.unmount();
  await act(async () => {});
  expect(mic.on).toBe(false);
  expect(sockets).toHaveLength(0);
});

it("says so when the microphone is not allowed", async () => {
  mic.granted = false;
  mockParams = { id: "s1", mode: "mock" };
  server({});
  await show(<LiveScreen />);
  await fireEvent.press(screen.getByText("Start listening"));
  expect(await screen.findByText("Allow the microphone to start listening.")).toBeTruthy();
});

it("offers no answers in a standard interview, also when coming back to one", async () => {
  mockParams = { id: "s1" };
  let answer = () => ({ status: 500, json: {} }) as object;
  server({ [`GET ${LIVE}`]: () => answer() });
  await show(<LiveScreen />);
  expect(await screen.findByText("Try again")).toBeTruthy(); // not known yet: nothing is offered
  expect(screen.queryByLabelText("Type a question")).toBeNull();
  answer = () => ({ json: { id: "s1", mode: "standard" } });
  await fireEvent.press(screen.getByText("Try again"));
  expect(await screen.findByText("Live answers off")).toBeTruthy();
  expect(screen.queryByLabelText("Type a question")).toBeNull();
});

it("keeps the sound the same length at another rate", () => {
  const out = resample(new Int16Array([0, 100, 200, 300]), 48000, 24000);
  expect([...out]).toEqual([0, 200]);
  expect(resample(new Int16Array(4410), 44100, 24000)).toHaveLength(2400);
});

it("lists what is coming up and what is done", async () => {
  client.setQueryData(["me"], { autoapply: true });
  server({
    "GET /api/auth/me": () => ({ json: { autoapply: true } }),
    "GET /api/autoapply/interviews": () => ({
      json: [
        {
          id: "i1",
          company: "Paystack",
          title: "Designer",
          status: "scheduled",
          scheduled_at: null,
        },
        { id: "i2", company: "Gone", title: "Designer", status: "cancelled", scheduled_at: null },
      ],
    }),
    "GET /api/sessions?limit=20": () => ({
      json: {
        items: [
          {
            id: "s1",
            company_name: null,
            started_at: "2026-12-01T10:00:00Z",
            duration_seconds: 60,
            question_count: 1,
            status: "ended",
          },
        ],
        next_cursor: null,
      },
    }),
    "POST /api/autoapply/interviews/i1/prepare": () => ({ json: {} }),
  });
  await show(<Interviews />);
  expect(await screen.findByText("Practice")).toBeTruthy();
  expect(await screen.findByText("Paystack")).toBeTruthy();
  expect(screen.queryByText("Gone")).toBeNull();
  await fireEvent.press(screen.getByText("Prepare"));
  await waitFor(() =>
    expect(mockRouter.push).toHaveBeenCalledWith({
      pathname: "/interview/new",
      params: { interview: "i1" },
    }),
  );
});

it("reviews one: scores, fixes, the answer beside its question", async () => {
  mockParams = { id: "s1" };
  server({
    [`GET ${LIVE}`]: () => ({
      json: {
        id: "s1",
        status: "ended",
        started_at: "2026-12-01T10:00:00Z",
        ended_at: "2026-12-01T10:05:00Z",
        scoring_status: "ready",
        scores: [
          {
            id: "x",
            question_text: "Why us?",
            answer_text: "Because",
            fixes: ["Give a number"],
            overall: 72,
            structure: 70,
            specificity: 60,
            impact: 80,
            relevance: 75,
            pace: 75,
          },
        ],
        gaps: [],
        utterances: [{ id: "u1", seq: 1, speaker: "partner", text: "Why us?" }],
        suggestions: [
          {
            id: "g1",
            utterance_id: "u1",
            question_text: "Why us?",
            output_text: "ANSWER: I use it daily. [note: CV]",
            feedback: null,
          },
        ],
      },
    }),
  });
  await show(<Review />);
  expect(await screen.findByText("72")).toBeTruthy();
  expect(screen.getByText("• Give a number")).toBeTruthy();
  expect(screen.getByText("I use it daily.")).toBeTruthy();
  expect(screen.getByText("note: CV")).toBeTruthy();
});

it("corrects a fact about a company", async () => {
  mockParams = { id: "c1" };
  const calls = server({
    "GET /api/companies/c1": () => ({
      json: {
        company: { id: "c1", name: "Acme", role: "Designer", last_researched_at: null },
        job: { id: "j", status: "ready", step_detail: "" },
        sources: [
          { id: "w", kind: "website", status: "ok", title: "Acme", url: "javascript:alert(1)" },
        ],
        brief: {
          web_search_done: true,
          sections: [
            {
              key: "what",
              title: "What they do",
              not_found: false,
              facts: [{ id: "f1", text: "They make anvils", source_ids: ["w"], pinned: false }],
            },
          ],
        },
      },
    }),
    "PUT /api/companies/c1/brief": () => ({ json: {} }),
  });
  await show(<CompanyScreen />);
  await fireEvent.press(await screen.findByText("They make anvils"));
  await fireEvent.changeText(screen.getByLabelText("Fact"), "They make rockets");
  await fireEvent.press(screen.getByText("Save"));
  await waitFor(() =>
    expect(calls.find((x) => x.key.startsWith("PUT"))?.body).toEqual({
      facts: [{ id: "f1", section_key: "what", text: "They make rockets", pinned: false }],
    }),
  );
  expect(screen.queryByRole("link")).toBeNull(); // only real web addresses can be opened
});

const BOX = {
  connected: false,
  can_connect: true,
  status: null,
  address: null,
  smtp_providers: [{ id: "gmail", label: "Gmail", help: "Google Account, Security." }],
};

it("connects Gmail with a secret that only this phone has", async () => {
  const calls = server({
    "POST /api/autoapply/mailbox/connect": () => ({
      json: { connected: false, url: "https://accounts.google.com/x" },
    }),
    "POST /api/autoapply/mailbox/finish": () => ({ json: { ...BOX, connected: true } }),
  });
  await openGmail();
  const { app_challenge } = calls[0].body as { app_challenge: string };
  expect(app_challenge).toMatch(/^[A-Za-z0-9_-]{43}$/);
  mockParams = { mailbox: "the-ticket" };
  await show(<Auth />);
  await waitFor(() => expect(mockRouter.dismissTo).toHaveBeenCalledWith("/email"));
  const sent = calls.at(-1)!.body as { ticket: string; verifier: string };
  expect(sent.ticket).toBe("the-ticket");
  expect(sent.verifier).not.toBe(app_challenge);
});

it("connects with an app password", async () => {
  client.setQueryData(["me"], { email: "ada@example.com" });
  const calls = server({
    "GET /api/autoapply/mailbox": () => ({ json: BOX }),
    "POST /api/autoapply/mailbox/connect-smtp": () => ({ json: { ...BOX, connected: true } }),
  });
  await show(<Email />);
  await fireEvent.press(await screen.findByText("Use an app password"));
  await fireEvent.changeText(screen.getByLabelText("App password"), "abcd efgh");
  await fireEvent.press(screen.getByText("Connect"));
  await waitFor(() =>
    expect(calls.find((x) => x.key.endsWith("connect-smtp"))?.body).toEqual({
      provider: "gmail",
      address: "ada@example.com",
      password: "abcd efgh",
    }),
  );
});

const HUNT = {
  enabled: true,
  regions: ["us"],
  roles: ["Designer"],
  pitch: "",
  daily_cap: 20,
  auto_send: false,
  sender_name: "Ada",
  postal_address: "",
  reach: "best",
  mailbox: "ada@example.com",
  ready: [],
  prefilled: false,
  paused: false,
};
const startups = (more: Parameters<typeof server>[0]) => {
  client.setQueryData(["me"], { outreach_access: "active" });
  return server({
    "GET /api/autoapply/mailbox": () => ({ json: { ...BOX, connected: true } }),
    "GET /api/hunt/settings": () => ({ json: HUNT }),
    "GET /api/hunt/delivery": () => ({ json: { approved: 0, blockers: [] } }),
    "GET /api/hunt/targets": () => ({
      json: [
        {
          id: "t1",
          startup: "Orbit",
          website: "https://orbit.example",
          one_liner: "Maps for ships",
          contact: "jobs@orbit.example",
          contact_source: "https://orbit.example/about",
          openings: [],
          fit_reasons: ["They hire designers"],
          step: 1,
          subject: "Design at Orbit",
          body: "Hello",
          status: "drafted",
        },
      ],
    }),
    ...more,
  });
};

it("sends a startup email only when they say so", async () => {
  const calls = startups({ "POST /api/hunt/targets/t1/approve": () => ({ json: {} }) });
  await show(<Startups />);
  expect(await screen.findByText("Design at Orbit")).toBeTruthy();
  expect(calls.some((x) => x.key.startsWith("POST"))).toBe(false);
  await fireEvent.press(screen.getByText("Send"));
  await waitFor(() => expect(calls.some((x) => x.key.endsWith("t1/approve"))).toBe(true));
});

it("turning emails on keeps how far to reach", async () => {
  const calls = startups({
    "GET /api/hunt/template": () => ({
      json: {
        first_subject: "Hi",
        first_body: "Hello {{company}}",
        follow_subject: "",
        follow_body: "",
        variables: {},
        follow_up_enabled: true,
        follow_up_days: 5,
        send_not_before: null,
        window_start: 8,
        window_end: 18,
        builtin: { company: "" },
        starter: {},
        unknown: [],
      },
    }),
    "PUT /api/hunt/template": () => ({ json: {} }),
    "PUT /api/hunt/settings": () => ({ json: HUNT }),
  });
  await show(<Startups />);
  await fireEvent.press(await screen.findByText("Emails"));
  await fireEvent.press(await screen.findByText("Edit"));
  await fireEvent.press(screen.getByLabelText("Days to wait: more"));
  await fireEvent.press(screen.getByText("Save and turn on"));
  await waitFor(() =>
    expect(calls.find((x) => x.key === "PUT /api/hunt/settings")?.body).toMatchObject({
      reach: "best",
      enabled: true,
    }),
  );
  expect(calls.find((x) => x.key === "PUT /api/hunt/template")?.body).toMatchObject({
    follow_up_days: 6,
    first_body: "Hello {{company}}",
  });
});

it("asks to be let in when startups are not open to them", async () => {
  client.setQueryData(["me"], { outreach_access: "none" });
  const calls = server({ "POST /api/hunt/access/request": () => ({ json: {} }) });
  await show(<Startups />);
  await fireEvent.press(await screen.findByText("Request access"));
  expect(await screen.findByText(/Your request is in/)).toBeTruthy();
  expect(calls.some((x) => x.key.endsWith("/access/request"))).toBe(true);
});
