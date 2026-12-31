import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { App } from "../../app/App";
import {
  BILLING,
  ME,
  mockApi,
  renderApp,
  stubSupportedBrowser,
} from "../../test-utils";

beforeEach(() => stubSupportedBrowser());
afterEach(() => vi.restoreAllMocks());

const place = (key: string, over: object = {}) => ({
  key,
  label: key === "whatsapp" ? "WhatsApp Status" : "LinkedIn",
  words: `Words for ${key}`,
  link: `https://www.rolequiver.com/s/${key}`,
  compose: `https://post.example/${key}`,
  computer: `https://computer.example/${key}`,
  paste: key === "linkedin",
  seen: false,
  opens: 0,
  ...over,
});
const shares = (over: object = {}) => ({
  locked: true,
  needed: 3,
  done: 1,
  image: "x",
  places: [place("whatsapp", { seen: true }), place("linkedin")],
  ...over,
});
const at = (path: string, d: object, locked = true) => {
  mockApi({
    "GET /api/me": () => ({ json: { ...ME, autoapply: true } }),
    "GET /api/shares": () => ({ json: d }),
    "GET /api/billing": () => ({ json: { ...BILLING, share_locked: locked } }),
  });
  renderApp(<App />, path);
};

const none = {
  demo: false,
  state: "setup",
  primary: {
    kind: "setup",
    label: "Set up Auto-Apply",
    href: "/auto-apply/setup",
  },
  campaign: { state: "none" },
  paused: false,
  mailbox: { connected: false },
  counts: {},
  channels: {},
  needs_input: [],
  recent: [],
  open_invites: [],
};

describe("sharing comes first for a new person", () => {
  const start = (path: string, campaign = "none") => {
    const live = { d: shares(), locked: true };
    mockApi({
      "GET /api/me": () => ({ json: { ...ME, autoapply: true } }),
      "GET /api/shares": () => ({ json: live.d }),
      "GET /api/billing": () => ({
        json: { ...BILLING, share_locked: live.locked },
      }),
      "GET /api/autoapply/dashboard": () => ({
        json: { ...none, campaign: { state: campaign } },
      }),
      "GET /api/notes": () => ({
        json: { role: "", content: "", updated_at: null },
      }),
    });
    renderApp(<App />, path);
    return live;
  };
  afterEach(() => delete window.Capacitor);

  it.each(["/dashboard", "/auto-apply", "/auto-apply/setup"])(
    "%s shows every place to share, and setup waits",
    async (path) => {
      start(path);
      const card = within(
        await screen.findByRole("region", { name: "Start here" }),
      );
      expect(
        await card.findByRole("link", { name: "Share on LinkedIn" }),
      ).toBeInTheDocument();
      expect(card.getByText("Shared")).toBeInTheDocument();
      expect(card.getByText(/1 done, 2 to go/)).toBeInTheDocument();
      expect(card.getByText(/Opens as soon as step 1/)).toBeInTheDocument();
      expect(screen.queryByRole("link", { name: /Set up/ })).toBeNull();
      expect(
        screen.queryByRole("navigation", { name: "Setup steps" }),
      ).toBeNull();
    },
  );

  it("opens setup the moment the last share is seen", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const live = start("/dashboard");
    const link = await screen.findByRole("link", { name: "Share on LinkedIn" });
    await userEvent
      .setup({ advanceTimers: vi.advanceTimersByTime })
      .click(link);
    live.d = shares({ locked: false, done: 3 });
    live.locked = false;
    await vi.advanceTimersByTimeAsync(4500);
    vi.useRealTimers();
    const card = within(screen.getByRole("region", { name: "Start here" }));
    expect(
      await card.findByRole("link", { name: "Set up Auto-Apply" }),
    ).toHaveAttribute("href", "/auto-apply/setup");
    expect(card.getByText(/free applications are open/)).toBeInTheDocument();
  });

  it("the iPhone app never asks for posts to open setup", async () => {
    window.Capacitor = {
      isNativePlatform: () => true,
      getPlatform: () => "ios",
    };
    start("/auto-apply");
    expect(
      await screen.findByRole("link", { name: "Set up Auto-Apply" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Start here" })).toBeNull();
  });
});

describe("sharing to unlock free applications", () => {
  it("shows how far they are, and copies the words where a network takes none", async () => {
    const user = userEvent.setup();
    at("/share", shares());
    expect(
      await screen.findByRole("heading", { name: /Share in 3 places/ }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("progressbar", { name: "Places shared" }),
    ).toHaveAttribute("aria-valuenow", "1");
    // the one that was seen has a tick, not a button
    expect(screen.getByText("Shared")).toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: "Share on WhatsApp Status" }),
    ).toBeNull();
    const link = screen.getByRole("link", { name: "Share on LinkedIn" });
    expect(link).toHaveAttribute("href", "https://computer.example/linkedin");
    await user.click(link);
    expect(await screen.findByText(/Words copied/)).toBeInTheDocument();
    expect(await navigator.clipboard.readText()).toBe(
      "Words for linkedin https://www.rolequiver.com/s/linkedin",
    );
  });

  it("says so once it is open", async () => {
    at("/share", shares({ locked: false, done: 3 }), false);
    expect(
      await screen.findByRole("heading", { name: /applications are open/ }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Go to Auto-Apply" }),
    ).toHaveAttribute("href", "/auto-apply");
  });
});
