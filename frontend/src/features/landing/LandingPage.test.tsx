import { screen, within } from "@testing-library/react";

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
} from "./LandingPage";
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
        name: /find the jobs and apply for you/i,
      }),
    ).toBeInTheDocument();
    expect(screen.getAllByText("InterviewMeet").length).toBeGreaterThan(0);
    for (const link of screen.getAllByRole("link", { name: /get started/i })) {
      expect(link).toHaveAttribute("href", "/signup");
    }
    for (const link of screen.getAllByRole("link", { name: /^sign in$/i })) {
      expect(link).toHaveAttribute("href", "/login");
    }
    for (const link of screen.getAllByRole("link", { name: /founder/i })) {
      expect(link).toHaveAttribute("href", "/founders");
    }
    expect(screen.getByRole("link", { name: "Privacy" })).toHaveAttribute(
      "href",
      "/privacy",
    );
  });

  it("sends a signed-in user straight to the dashboard", async () => {
    stubSupportedBrowser();
    mockApi({ "GET /api/me": () => ({ json: ME }) });
    renderApp(<App />, "/");
    expect(
      await screen.findByRole("heading", { name: "Dashboard" }),
    ).toBeInTheDocument();
  });

  it("works in a browser the app does not support (for example a phone)", async () => {
    mockApi({ "GET /api/me": () => UNAUTH }); // no stubSupportedBrowser: jsdom is unsupported
    renderApp(<App />, "/");
    expect(
      await screen.findByRole("heading", { level: 1 }),
    ).toBeInTheDocument();
    expect(screen.queryByText(/isn't supported/i)).not.toBeInTheDocument();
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
    expect(text).toMatch(/partner who knows/i); // the consent positioning is on the page
    expect(text).not.toMatch(/no feature to hide/i); // not true of the apps
  });

  it("marks every illustration as an example", async () => {
    mockApi({ "GET /api/me": () => UNAUTH });
    const { container } = renderApp(<App />, "/");
    await screen.findByRole("heading", { level: 1 });
    const windows = container.querySelectorAll('div[aria-hidden="true"]');
    expect(windows.length).toBeGreaterThan(0);
    windows.forEach((w) => expect(w.textContent).toMatch(/example/i));
  });
});

describe("the plans", () => {
  const PLANS = {
    plans_enabled: true,
    payments_enabled: true,
    free_daily_applications: 3,
    max_daily_applications: 20,
    referrals_per_reward: 5,
    referral_reward_credits: 50,
    prices: [
      {
        currency: "USD",
        offers: [
          { credits: 50, amount: 500 },
          { credits: 250, amount: 2100 },
        ],
      },
    ],
  };
  const at = (over: object) => {
    mockApi({
      "GET /api/me": () => UNAUTH,
      "GET /api/plans": () => ({ json: { ...PLANS, ...over } }),
    });
    renderApp(<App />, "/");
  };

  it("are the server's own limits and prices", async () => {
    at({});
    const plans = within(
      (await screen.findByRole("heading", { name: "Free to start." })).closest(
        "section",
      )!,
    );
    expect(plans.getByText("Up to 3 applications a day.")).toBeInTheDocument();
    expect(plans.getByText(/up to 20 a day/)).toBeInTheDocument();
    expect(plans.getByText("$5")).toBeInTheDocument();
    expect(plans.getByText("250 credits").parentElement).toHaveTextContent(
      "$21 · $0.08 each",
    );
    expect(plans.getByRole("link", { name: "Get credits" })).toHaveAttribute(
      "href",
      "/signup",
    );
    expect(plans.getByText(/Invite 5 friends/)).toHaveTextContent("50 credits");
  });

  it("say credits are opening soon while nobody can pay", async () => {
    at({ payments_enabled: false });
    await screen.findByRole("heading", { name: "Credits" });
    expect(screen.queryByRole("link", { name: "Get credits" })).toBeNull();
    expect(screen.getByText("Opening soon")).toBeInTheDocument();
  });

  it("are left out when they are off", async () => {
    at({ plans_enabled: false });
    await screen.findByRole("heading", { level: 1 });
    expect(screen.queryByText("Free to start.")).toBeNull();
    expect(screen.queryByRole("link", { name: "Plans" })).toBeNull();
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
