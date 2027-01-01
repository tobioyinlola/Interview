import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import {
  ME,
  UNAUTH,
  mockApi,
  renderApp,
  stubSupportedBrowser,
} from "../../test-utils";
import { App } from "../../app/App";
import {
  ANDROID_DOWNLOAD_URL,
  MAC_ARM_DOWNLOAD_URL,
  MAC_INTEL_DOWNLOAD_URL,
  TAURI_MAC_DOWNLOAD_URL,
  TAURI_WINDOWS_DOWNLOAD_URL,
  WINDOWS_DOWNLOAD_URL,
} from "./downloadLinks";
import "./LandingPage"; // loaded on demand in the app; ready here so the first test need not wait
import main from "../../main.tsx?raw";
import tailwindConfig from "../../../tailwind.config.js?raw";

afterEach(() => vi.restoreAllMocks());

describe("landing page", () => {
  it("is what a signed-out visitor sees at /, with sign-in calls to action", async () => {
    stubSupportedBrowser();
    mockApi({ "GET /api/me": () => UNAUTH });
    renderApp(<App />, "/");
    expect(
      await screen.findByRole("heading", {
        level: 1,
        name: /we find the jobs and apply for you/i,
      }),
    ).toBeInTheDocument();
    expect(
      screen.getAllByRole("img", { name: "RoleQuiver" }).length,
    ).toBeGreaterThan(0);
    for (const link of screen.getAllByRole("link", { name: /get started/i })) {
      expect(link).toHaveAttribute("href", "/signup");
    }
    for (const link of screen.getAllByRole("link", { name: /^sign in$/i })) {
      expect(link).toHaveAttribute("href", "/login");
    }
    for (const link of screen.getAllByRole("link", { name: /founder/i })) {
      expect(link).toHaveAttribute("href", "/founders");
    }
    expect(
      screen.getByRole("link", { name: "Privacy Policy" }),
    ).toHaveAttribute("href", "/privacy");
  });

  it("sends a signed-in user straight to the dashboard", async () => {
    stubSupportedBrowser();
    mockApi({ "GET /api/me": () => ({ json: ME }) });
    renderApp(<App />, "/");
    expect(
      await screen.findByRole("heading", { name: /^Hi/ }),
    ).toBeInTheDocument();
  });

  it("works in a browser the app does not support (for example a phone)", async () => {
    mockApi({ "GET /api/me": () => UNAUTH }); // no stubSupportedBrowser: jsdom is unsupported
    renderApp(<App />, "/");
    expect(
      await screen.findByRole("heading", { level: 1 }),
    ).toBeInTheDocument();
  });

  it("states only what the product does: no invented statistics, ratings or logos", async () => {
    mockApi({ "GET /api/me": () => UNAUTH });
    const { container } = renderApp(<App />, "/");
    await screen.findByRole("heading", { level: 1 });
    const text = container.textContent ?? "";
    for (const invented of [
      /trustpilot/i,
      /180k/i,
      /94%/,
      /stanford|harvard|mit\b/i,
      /testimonial/i,
    ]) {
      expect(text).not.toMatch(invented);
    }
    expect(text).toMatch(/wherever AI help is allowed/i); // the consent positioning is on the page
    expect(text).not.toMatch(/no feature to hide/i); // not true of the apps
  });

  it("shows no made-up companies, people or examples, and no prices", async () => {
    site();
    const { container } = renderApp(<App />, "/");
    await screen.findByRole("heading", { level: 1 });
    await screen.findByText("Up to 3 applications a day");
    const text = container.textContent ?? "";
    for (const gone of [
      /example(?! co)/i,
      /northwind|lumen|farmlane|orbit|amara/i,
      /credit/i,
      /[$₦]\s?\d/,
      /\bbuy\b|\bpay for\b/i,
    ])
      expect(text).not.toMatch(gone);
    expect(screen.queryByRole("link", { name: "Plans" })).toBeNull();
  });
});

const PLANS = {
  plans_enabled: true,
  payments_enabled: true,
  free_daily_applications: 3,
  free_application_days: 0,
  sessions_free: false,
  max_daily_applications: 20,
  referrals_per_reward: 5,
  referral_reward_credits: 50,
  prices: [],
};
const job = (title: string, over: object = {}) => ({
  title,
  company: `${title} Ltd`,
  place: "Lagos, Nigeria",
  arrangement: "hybrid",
  days: 0,
  via: null,
  ...over,
});
const JOBS = ["Nurse", "Teacher", "Driver", "Chef"].map((t) => job(t));

/** The website with a server behind it: what was asked for decides which jobs come back. */
function site(over: Parameters<typeof mockApi>[0] = {}) {
  return mockApi({
    "GET /api/me": () => UNAUTH,
    "GET /api/plans": () => ({ json: PLANS }),
    "GET /api/auth/providers": () => ({
      json: { google: false, country: "Nigeria" },
    }),
    "GET /api/open-jobs": ({ query }) => {
      const role = query.get("role")!.toLowerCase();
      const jobs = JOBS.filter((j) => j.title.toLowerCase().includes(role));
      return { json: { open: 11964, today: 431, found: jobs.length, jobs } };
    },
    ...over,
  });
}

describe("trying it before signing up", () => {
  const start = async () => {
    renderApp(<App />, "/");
    return within(await screen.findByRole("region", { name: "Try it now." }));
  };
  const top = (t: ReturnType<typeof within>) =>
    t
      .findAllByRole("heading", { level: 3 })
      .then((h: HTMLElement[]) => h.at(-1)!.textContent);
  const want = (t: ReturnType<typeof within>) =>
    userEvent.click(t.getAllByRole("button", { name: "I want this" }).at(-1)!);
  afterEach(() => localStorage.clear());

  it("says how many jobs are really open", async () => {
    site();
    await start();
    expect((await screen.findAllByText("11,964")).length).toBeGreaterThan(0);
  });

  it("starts from where they are, and each choice brings the next job", async () => {
    site();
    const t = await start();
    expect(await top(t)).toBe("Nurse");
    expect(t.getByLabelText("Where you can work")).toHaveValue("Nigeria");
    expect(t.getByText("Nurse Ltd")).toBeInTheDocument();
    expect(t.getByText("Posted today")).toBeInTheDocument();
    await userEvent.click(t.getByRole("button", { name: "Not for me" }));
    await waitFor(async () => expect(await top(t)).toBe("Teacher"));
  });

  it("after three it shows the way in, and sign-up starts from what they said", async () => {
    site();
    const t = await start();
    await userEvent.type(t.getByLabelText("The job you want"), "e");
    await top(t);
    for (let i = 0; i < 3; i++) await want(t);
    expect(await t.findByText("That's a day's work.")).toBeInTheDocument();
    await userEvent.type(t.getByLabelText("The job you want"), "x");
    expect(
      await t.findByText("No ex jobs in Nigeria right now."),
    ).toBeInTheDocument();
    await userEvent.clear(t.getByLabelText("The job you want"));
    await userEvent.type(t.getByLabelText("The job you want"), "Teacher");
    await userEvent.selectOptions(
      t.getByLabelText("Where you can work"),
      "Ghana",
    );
    await waitFor(async () => expect(await top(t)).toBe("Teacher"));
    await want(t);
    await userEvent.click(
      await t.findByRole("button", { name: "Get started for free" }),
    );
    expect(
      await screen.findByText(/we look for Teacher jobs for you/),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("Country")).toHaveValue("Ghana");
  });

  it("credits the job site a job was found on", async () => {
    site({
      "GET /api/open-jobs": () => ({
        json: {
          open: 1,
          today: 1,
          found: 1,
          jobs: [job("Nurse", { via: "MyJobMag" })],
        },
      }),
    });
    const t = await start();
    expect(await t.findByText("Found on MyJobMag")).toBeInTheDocument();
  });

  it("still leads to sign-up when jobs cannot be loaded", async () => {
    site({ "GET /api/open-jobs": () => ({ status: 503, json: {} }) });
    const t = await start();
    expect(
      await t.findByRole(
        "button",
        { name: "Get started for free" },
        { timeout: 5000 },
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText(/jobs open right now/)).toBeNull();
  });
});

describe("the film", () => {
  it("is at the top, says what it shows, and can be stopped", async () => {
    site();
    renderApp(<App />, "/");
    const film = await screen.findByLabelText(/^A short film without sound/);
    expect(film).toHaveAttribute("playsinline");
    expect(
      screen.getByRole("button", { name: /(Play|Pause) the film/ }),
    ).toBeInTheDocument();
  });

  it("ends on the way in, and can be seen again", async () => {
    site();
    renderApp(<App />, "/");
    const top = within(
      await screen.findByRole("region", { name: "Start here" }),
    );
    expect(top.getAllByRole("link", { name: /for free/ })).toHaveLength(1);
    fireEvent.ended(screen.getByLabelText(/^A short film/));
    expect(top.getAllByRole("link", { name: /for free/ })).toHaveLength(2);
    await userEvent.click(
      screen.getByRole("button", { name: "Play the film again" }),
    );
    expect(top.getAllByRole("link", { name: /for free/ })).toHaveLength(1);
  });

  it("offers interview support only where it is allowed", async () => {
    site();
    const { container } = renderApp(<App />, "/");
    expect(
      await screen.findByRole("heading", { name: "Interview support" }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/wherever AI help is allowed\./),
    ).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/interview practice/i);
  });
});

describe("motion and questions", () => {
  it("lets a person hold the page still, and start it again", async () => {
    site();
    renderApp(<App />, "/");
    await userEvent.click(
      await screen.findByRole("button", { name: "Pause the animations" }),
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Play the animations" }),
    );
    expect(
      screen.getByRole("button", { name: "Pause the animations" }),
    ).toBeInTheDocument();
  });

  it("opens an answer, with the server's own free limit", async () => {
    site();
    renderApp(<App />, "/");
    const q = await screen.findByRole("button", { name: /Is it really free/ });
    expect(q).toHaveAttribute("aria-expanded", "false");
    await userEvent.click(q);
    expect(q).toHaveAttribute("aria-expanded", "true");
    expect(
      screen.getByText(
        "Yes. Up to 3 applications a day are free, with no card.",
      ),
    ).toBeInTheDocument();
  });

  it("says when the free days end, and promises no number while limits are off", async () => {
    site({
      "GET /api/plans": () => ({
        json: { ...PLANS, free_application_days: 7 },
      }),
    });
    const { unmount } = renderApp(<App />, "/");
    expect(
      await screen.findByText("Up to 3 applications a day, for 7 days"),
    ).toBeInTheDocument();
    unmount();
    site({
      "GET /api/plans": () => ({ json: { ...PLANS, plans_enabled: false } }),
    });
    renderApp(<App />, "/");
    await screen.findByText("Applications sent for you");
    expect(screen.queryByText(/Is it really free/)).toBeNull();
  });
});

describe("brand tokens", () => {
  it("uses the same colours and lettering as the phone app", async () => {
    const cfg = tailwindConfig.toLowerCase();
    for (const hex of ["#f4f4f5", "#ffffff", "#1a1a1c", "#66666e"])
      expect(cfg).toContain(hex);
    expect(cfg).toContain("plus jakarta sans variable");
    expect(main).toContain("@fontsource-variable/plus-jakarta-sans/wght.css");
    expect(main).toContain(
      "@fontsource-variable/plus-jakarta-sans/wght-italic.css",
    );
  });
});

describe("header", () => {
  it("blends into the page: no card, background or shadow of its own", async () => {
    mockApi({ "GET /api/me": () => UNAUTH });
    renderApp(<App />, "/");
    const nav = await screen.findByRole("navigation", { name: "Main" });
    expect(nav.className).not.toMatch(/bg-surface|shadow|rounded/);
  });
});

describe("the desktop download", () => {
  it("offers the Windows installer from the landing page", async () => {
    stubSupportedBrowser();
    mockApi({ "GET /api/me": () => UNAUTH });
    renderApp(<App />, "/");
    const link = await screen.findByRole("link", {
      name: "Download for Windows",
    });
    expect(link).toHaveAttribute("href", WINDOWS_DOWNLOAD_URL);
    expect(WINDOWS_DOWNLOAD_URL).toMatch(
      /^https:\/\/github\.com\/.+\/releases\/download\/desktop-latest\/InterviewMeet-Setup\.exe$/,
    );
    expect(
      screen.getByRole("link", { name: "Download for Mac (Apple silicon)" }),
    ).toHaveAttribute("href", MAC_ARM_DOWNLOAD_URL);
    expect(
      screen.getByRole("link", { name: "Mac with an Intel chip" }),
    ).toHaveAttribute("href", MAC_INTEL_DOWNLOAD_URL);
    expect(
      screen.getByRole("link", { name: "Download for Android" }),
    ).toHaveAttribute("href", ANDROID_DOWNLOAD_URL);
    expect(ANDROID_DOWNLOAD_URL).toMatch(
      /releases\/download\/android-latest\/InterviewMeet-android\.apk$/,
    );
    expect(MAC_ARM_DOWNLOAD_URL).toMatch(
      /releases\/download\/desktop-latest\/InterviewMeet-mac-arm64\.dmg$/,
    );
    expect(
      screen.getByText(/right-click it and choose Open/),
    ).toBeInTheDocument();
  });

  it("also offers the new desktop app (beta) from its own fixed release", async () => {
    stubSupportedBrowser();
    mockApi({ "GET /api/me": () => UNAUTH });
    renderApp(<App />, "/");
    const win = await screen.findByRole("link", { name: "Windows" });
    expect(win).toHaveAttribute("href", TAURI_WINDOWS_DOWNLOAD_URL);
    expect(
      screen.getByRole("link", { name: "Mac (Apple silicon)" }),
    ).toHaveAttribute("href", TAURI_MAC_DOWNLOAD_URL);
    // a separate release from the one installed Electron apps and the buttons above use
    expect(TAURI_WINDOWS_DOWNLOAD_URL).toMatch(
      /releases\/download\/tauri-latest\/InterviewMeet-Tauri-Setup\.exe$/,
    );
    expect(TAURI_MAC_DOWNLOAD_URL).toMatch(
      /releases\/download\/tauri-latest\/InterviewMeet-Tauri-mac-arm64\.dmg$/,
    );
  });
});
