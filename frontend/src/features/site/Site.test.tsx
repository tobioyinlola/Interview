import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import {
  chooseCookies,
  cookieChoice,
  resetConsent,
} from "../../analytics/consent";
import { App } from "../../app/App";
import { ME, UNAUTH, mockApi, renderApp } from "../../test-utils";
import "../landing/LandingPage";

afterEach(() => vi.restoreAllMocks());

const PAGES = ["/", "/founders", "/contact", "/terms", "/privacy", "/cookies"];

describe("every page of the website", () => {
  it.each(PAGES)("has the header and the footer (%s)", async (path) => {
    mockApi({ "GET /api/me": () => UNAUTH });
    renderApp(<App />, path);
    const foot = within(
      await screen.findByRole("navigation", { name: "Footer" }),
    );
    for (const [name, to] of [
      ["Contact us", "/contact"],
      ["Terms and Conditions", "/terms"],
      ["Privacy Policy", "/privacy"],
      ["Cookie policy", "/cookies"],
      ["How it works", "/#how"],
    ])
      expect(foot.getByRole("link", { name })).toHaveAttribute("href", to);
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
  });

  it("opens and closes its menu on a phone", async () => {
    mockApi({ "GET /api/me": () => UNAUTH });
    renderApp(<App />, "/terms");
    await userEvent.click(
      await screen.findByRole("button", { name: "Open the menu" }),
    );
    const menu = document.getElementById("site-menu")!;
    expect(within(menu).getByRole("link", { name: "Sign in" })).toBeVisible();
    await userEvent.keyboard("{Escape}");
    expect(document.getElementById("site-menu")).toBeNull();
    await userEvent.click(
      screen.getByRole("button", { name: "Open the menu" }),
    );
    await userEvent.click(
      within(document.getElementById("site-menu")!).getByRole("link", {
        name: "Contact",
      }),
    );
    expect(
      await screen.findByRole("heading", { name: "Talk to us." }),
    ).toBeInTheDocument();
    expect(document.getElementById("site-menu")).toBeNull();
    expect(document.body.style.overflow).toBe("");
  });

  it("gives someone signed in a way back to the app, not links to a page they cannot see", async () => {
    mockApi({ "GET /api/me": () => ({ json: ME }) });
    renderApp(<App />, "/privacy");
    expect(
      await screen.findByRole("link", { name: "Open RoleQuiver" }),
    ).toHaveAttribute("href", "/dashboard");
    expect(screen.queryByRole("link", { name: "How it works" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Sign in" })).toBeNull();
  });
});

describe("the cookie question", () => {
  const ask = () => screen.queryByRole("region", { name: /cookies/i });
  beforeEach(() => {
    localStorage.clear();
    resetConsent();
    mockApi({ "GET /api/me": () => UNAUTH });
  });

  it("asks a new visitor, and does not ask again after an answer", async () => {
    renderApp(<App />, "/");
    await userEvent.click(
      await screen.findByRole("button", { name: "Decline" }),
    );
    expect(ask()).toBeNull();
    expect(cookieChoice()).toBe("needed");
    expect(Object.keys(localStorage)).toEqual(["im-cookie-choice"]);
  });

  it("can be changed later from the bottom of any page", async () => {
    chooseCookies("needed");
    renderApp(<App />, "/terms");
    const change = await screen.findByRole("button", {
      name: "Cookie choices",
    });
    expect(ask()).toBeNull();
    await userEvent.click(change);
    await userEvent.click(screen.getByRole("button", { name: "Accept" }));
    expect(cookieChoice()).toBe("all");
    expect(ask()).toBeNull();
  });

  it("is not asked when the browser already says no", async () => {
    Object.defineProperty(navigator, "globalPrivacyControl", {
      value: true,
      configurable: true,
    });
    renderApp(<App />, "/terms");
    await screen.findByRole("button", { name: "Cookie choices" });
    expect(ask()).toBeNull();
    delete (navigator as unknown as Record<string, unknown>)
      .globalPrivacyControl;
  });
});

describe("the contact page", () => {
  const fill = async () => {
    await userEvent.type(await screen.findByLabelText("Name"), "Kofi Mensah");
    await userEvent.type(
      screen.getByLabelText("Email address"),
      "kofi@example.com",
    );
    await userEvent.type(
      screen.getByLabelText("Message"),
      "Can I use this from Ghana?",
    );
    await userEvent.click(screen.getByRole("button", { name: "Send message" }));
  };

  it("sends a message without an account and says where the answer goes", async () => {
    const calls = mockApi({
      "GET /api/me": () => UNAUTH,
      "POST /api/support/contact": () => ({
        status: 202,
        json: { status: "sent" },
      }),
    });
    renderApp(<App />, "/contact");
    await fill();
    expect(
      await screen.findByRole("heading", { name: "Message sent." }),
    ).toHaveFocus();
    expect(screen.getByText(/answer at kofi@example.com/)).toBeInTheDocument();
    expect(calls.find((c) => c.key.endsWith("/contact"))?.body).toEqual({
      name: "Kofi Mensah",
      email: "kofi@example.com",
      category: "question",
      message: "Can I use this from Ghana?",
      website: "",
    });
  });

  it("keeps what was written when it could not be sent", async () => {
    mockApi({
      "GET /api/me": () => UNAUTH,
      "POST /api/support/contact": () => ({
        status: 429,
        json: {
          error: {
            code: "too_many_requests",
            message: "Too many messages today. Please try tomorrow.",
            request_id: "r",
          },
        },
      }),
    });
    renderApp(<App />, "/contact");
    await fill();
    expect(await screen.findByRole("alert")).toHaveTextContent("Too many");
    expect(screen.getByLabelText("Message")).toHaveValue(
      "Can I use this from Ghana?",
    );
  });

  it("fills in the name and address of someone signed in", async () => {
    mockApi({
      "GET /api/me": () => ({ json: { ...ME, full_name: "Ada Okoye" } }),
    });
    renderApp(<App />, "/contact");
    await waitFor(() =>
      expect(screen.getByLabelText("Name")).toHaveValue("Ada Okoye"),
    );
  });
});
