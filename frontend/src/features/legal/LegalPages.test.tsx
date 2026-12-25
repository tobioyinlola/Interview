import { screen } from "@testing-library/react";

import { App } from "../../app/App";
import {
  ME,
  UNAUTH,
  mockApi,
  renderApp,
  stubSupportedBrowser,
} from "../../test-utils";

beforeEach(() => stubSupportedBrowser());
afterEach(() => vi.restoreAllMocks());

describe("terms and privacy", () => {
  it("are public: readable without signing in", async () => {
    mockApi({ "GET /api/me": () => UNAUTH });
    renderApp(<App />, "/terms");
    expect(
      await screen.findByRole("heading", { name: "Terms and Conditions" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Sign in" })).toBeNull();
  });

  it("say when interview help may be used, that others must be told, and what the apps hide", async () => {
    mockApi({ "GET /api/me": () => UNAUTH });
    renderApp(<App />, "/terms");
    await screen.findByRole("heading", { name: "Terms and Conditions" });
    for (const said of [
      /mock interviews with a friend, mentor or peer who knows/,
      /has allowed the assistant/,
      /tell everyone on the call .* and get their agreement/,
      /differ by country and state/,
      /never signs in anywhere/,
      /keep their own windows out of screen recordings and screen sharing/,
    ])
      expect(screen.getByText(said)).toBeInTheDocument();
    // the apps do hide their windows, so the page must never say they cannot
    expect(document.body).not.toHaveTextContent(/no feature to hide/i);
  });

  it("the privacy page names everyone who receives something, and what is not kept", async () => {
    mockApi({ "GET /api/me": () => UNAUTH });
    renderApp(<App />, "/privacy");
    await screen.findByRole("heading", { name: "Privacy Policy" });
    const text = document.body.textContent ?? "";
    for (const who of [
      "Employers",
      "OpenAI",
      "Deepgram",
      "Google",
      "Resend",
      "Paystack",
      "Railway",
    ])
      expect(text).toContain(who);
    expect(text).toMatch(/turned into text and then discarded/);
    expect(text).toMatch(/the file you upload/); // employers get it, so it is kept
    expect(text).toMatch(/backups within 30 days/);
    expect(text).toMatch(/Limited Use/);
  });

  it("every line in the contents goes to a part of the page", async () => {
    mockApi({ "GET /api/me": () => UNAUTH });
    const { container } = renderApp(<App />, "/privacy");
    await screen.findByRole("heading", { name: "Privacy Policy" });
    const links = container.querySelectorAll('main a[href^="#"]');
    expect(links.length).toBeGreaterThan(10);
    for (const a of links)
      expect(
        container.querySelector(a.getAttribute("href")!),
      ).toBeInTheDocument();
  });

  it("the sign-in page links to both before the user agrees", async () => {
    mockApi({ "GET /api/me": () => UNAUTH });
    renderApp(<App />, "/login");
    expect(await screen.findByRole("link", { name: "terms" })).toHaveAttribute(
      "href",
      "/terms",
    );
    expect(
      screen.getByRole("link", { name: "privacy notice" }),
    ).toHaveAttribute("href", "/privacy");
    expect(
      screen.getByText(
        /Mock interviews only, with a partner who knows the assistant is on/,
      ),
    ).toBeInTheDocument();
  });

  it("signed-in people reach both from Settings, Privacy and data", async () => {
    mockApi({
      "GET /api/me": () => ({ json: ME }),
      "GET /api/notes": () => ({
        json: { role: "", content: "", updated_at: null },
      }),
    });
    renderApp(<App />, "/settings/privacy");
    expect(
      await screen.findByRole("link", { name: "terms of use" }),
    ).toHaveAttribute("href", "/terms");
    expect(
      screen.getByRole("link", { name: "privacy notice" }),
    ).toHaveAttribute("href", "/privacy");
  });
});
