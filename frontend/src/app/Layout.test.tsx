import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useEffect } from "react";
import { Route, Routes } from "react-router-dom";

import { ME, mockApi, renderApp, stubSupportedBrowser } from "../test-utils";
import { App } from "./App";

beforeEach(() => stubSupportedBrowser());
afterEach(() => vi.restoreAllMocks());

const signedIn = (me: object = { ...ME, startup_outreach: true }) =>
  mockApi({
    "GET /api/me": () => ({ json: me }),
    "GET /api/notes": () => ({
      json: { role: "", content: "", updated_at: null },
    }),
    "GET /api/companies": () => ({ json: [] }),
    "GET /api/sessions": () => ({ json: { items: [], next_cursor: null } }),
  });

describe("app shell", () => {
  it("has a back button on every page except Overview, that returns to the page before", async () => {
    signedIn();
    renderApp(<App />, "/dashboard");
    const nav = within(await screen.findByRole("navigation", { name: "Main" }));
    expect(
      screen.queryByRole("button", { name: "Back to the previous page" }),
    ).toBeNull();
    await userEvent.click(nav.getByRole("link", { name: "Settings" }));
    const back = await screen.findByRole("button", {
      name: "Back to the previous page",
    });
    await userEvent.click(back);
    await waitFor(() =>
      expect(
        screen.queryByRole("button", { name: "Back to the previous page" }),
      ).toBeNull(),
    );
  });

  it("groups navigation into Menu and Account and marks the current page", async () => {
    signedIn();
    renderApp(<App />, "/dashboard");
    const nav = within(await screen.findByRole("navigation", { name: "Main" }));
    for (const name of [
      "Overview",
      "Startup",
      "Interview",
      "Settings",
      "Contact support",
    ]) {
      expect(nav.getByRole("link", { name })).toBeInTheDocument();
    }
    for (const group of ["Menu", "Account"])
      expect(nav.getByText(group)).toBeInTheDocument();
    expect(nav.getByRole("link", { name: "Overview" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(nav.getByRole("link", { name: "Startup" })).not.toHaveAttribute(
      "aria-current",
    );
  });

  it("keeps past interviews under Interview, and both ways to reach founders under one link", async () => {
    signedIn({ ...ME, startup_outreach: true, founder_intro: true });
    renderApp(<App />, "/sessions");
    const nav = within(await screen.findByRole("navigation", { name: "Main" }));
    expect(await nav.findByRole("link", { name: "Interview" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(nav.queryByRole("link", { name: "Startup" })).toBeNull();
    await userEvent.click(nav.getByRole("link", { name: "Reach a founder" }));
    const tabs = within(
      await screen.findByRole("navigation", { name: "Reach a founder" }),
    );
    expect(
      tabs.getByRole("link", { name: "One introduction" }),
    ).toHaveAttribute("aria-current", "page");
    await userEvent.click(tabs.getByRole("link", { name: "Startup outreach" }));
    expect(
      await screen.findByText(/By invitation for now/),
    ).toBeInTheDocument();
    expect(nav.getByRole("link", { name: "Reach a founder" })).toHaveAttribute(
      "aria-current",
      "page",
    );
  });

  it("has no CV item in the menu: the CV lives in Settings", async () => {
    signedIn();
    renderApp(<App />, "/dashboard");
    const nav = within(await screen.findByRole("navigation", { name: "Main" }));
    expect(nav.queryByRole("link", { name: "CV" })).toBeNull();
    expect(nav.getByRole("link", { name: "Settings" })).toHaveAttribute(
      "href",
      "/settings",
    );
  });

  it("has no link to the back office: it is a separate place", async () => {
    signedIn();
    renderApp(<App />, "/dashboard");
    await screen.findByRole("navigation", { name: "Main" });
    expect(
      screen.queryByRole("link", { name: /admin|back office/i }),
    ).toBeNull();
  });

  it("opens and closes the menu on small screens", async () => {
    signedIn();
    renderApp(<App />, "/dashboard");
    const toggle = await screen.findByRole("button", { name: "Open menu" });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    await userEvent.click(toggle);
    expect(screen.getByRole("button", { name: "Close menu" })).toHaveAttribute(
      "aria-expanded",
      "true",
    );
    await userEvent.click(
      within(screen.getByRole("navigation", { name: "Main" })).getByRole(
        "link",
        { name: "Startup" },
      ),
    );
    expect(
      await screen.findByRole("button", { name: "Open menu" }),
    ).toBeInTheDocument(); // closed on navigation
  });

  it("shows who is signed in and a sign-out button", async () => {
    signedIn();
    renderApp(<App />, "/dashboard");
    expect(await screen.findByText("me@example.com")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Sign out" }),
    ).toBeInTheDocument();
  });
});

describe("collapsible sidebar", () => {
  beforeEach(() => localStorage.removeItem("meet-practice-sidebar-collapsed"));

  it("collapses to icons and expands again, keeping every link reachable by name", async () => {
    signedIn();
    renderApp(<App />, "/dashboard");
    const side = (
      await screen.findByRole("navigation", { name: "Main" })
    ).closest("aside") as HTMLElement;
    expect(side.className).toMatch(/lg:w-64/);
    await userEvent.click(
      screen.getByRole("button", { name: "Collapse sidebar" }),
    );
    expect(side.className).toMatch(/lg:w-\[84px\]/);
    const expand = screen.getByRole("button", { name: "Expand sidebar" });
    expect(expand).toHaveAttribute("aria-expanded", "false");
    // the names are still there for screen readers and as tooltips
    const nav = within(screen.getByRole("navigation", { name: "Main" }));
    expect(nav.getByRole("link", { name: "Startup" })).toHaveAttribute(
      "title",
      "Startup",
    );
    expect(nav.getByRole("link", { name: "Overview" })).toBeInTheDocument();
    await userEvent.click(expand);
    expect(side.className).toMatch(/lg:w-64/);
    expect(
      screen.getByRole("button", { name: "Collapse sidebar" }),
    ).toHaveAttribute("aria-expanded", "true");
  });

  it("remembers the choice for next time", async () => {
    signedIn();
    const { unmount } = renderApp(<App />, "/dashboard");
    await userEvent.click(
      await screen.findByRole("button", { name: "Collapse sidebar" }),
    );
    expect(localStorage.getItem("meet-practice-sidebar-collapsed")).toBe("1");
    unmount();
    vi.restoreAllMocks();
    stubSupportedBrowser();
    signedIn();
    renderApp(<App />, "/dashboard");
    expect(
      await screen.findByRole("button", { name: "Expand sidebar" }),
    ).toBeInTheDocument();
  });

  it("still works when the browser will not store the choice", async () => {
    signedIn();
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    renderApp(<App />, "/dashboard");
    await userEvent.click(
      await screen.findByRole("button", { name: "Collapse sidebar" }),
    );
    expect(
      screen.getByRole("button", { name: "Expand sidebar" }),
    ).toBeInTheDocument();
  });
});

describe("top bar on every page", () => {
  const withName = { ...ME, full_name: "Jordan Reyes", onboarded: true };

  it.each([
    "/dashboard",
    "/settings/cv",
    "/companies",
    "/sessions",
    "/settings",
  ])("has the search box and the account button on %s", async (path) => {
    signedIn(withName);
    renderApp(<App />, path);
    expect(await screen.findByRole("combobox")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Account menu for Jordan Reyes" }),
    ).toBeInTheDocument();
  });

  it("no longer has a New practice button on the dashboard", async () => {
    signedIn(withName);
    renderApp(<App />, "/dashboard");
    await screen.findByRole("combobox");
    expect(screen.queryByRole("link", { name: "New practice" })).toBeNull();
  });

  it("shows the person's initials and first name on the button", async () => {
    signedIn(withName);
    renderApp(<App />, "/dashboard");
    const btn = await screen.findByRole("button", {
      name: /Account menu for Jordan Reyes/,
    });
    expect(btn).toHaveTextContent("JR");
    expect(btn).toHaveTextContent("Jordan");
  });

  it("opens a menu with the account links, and closes it with Escape, returning focus", async () => {
    signedIn(withName);
    renderApp(<App />, "/dashboard");
    const btn = await screen.findByRole("button", {
      name: /Account menu/,
    });
    expect(btn).toHaveAttribute("aria-expanded", "false");
    await userEvent.click(btn);
    expect(btn).toHaveAttribute("aria-expanded", "true");
    const menu = within(screen.getByRole("menu", { name: "Account" }));
    expect(menu.getByText("Jordan Reyes")).toBeInTheDocument();
    expect(menu.getByText("me@example.com")).toBeInTheDocument();
    expect(menu.getByRole("menuitem", { name: "Settings" })).toHaveAttribute(
      "href",
      "/settings",
    );
    for (const gone of ["Update my focus", "Help", "Privacy", "Terms"])
      expect(menu.queryByRole("menuitem", { name: gone })).toBeNull();
    expect(
      menu.getByRole("menuitem", { name: "Sign out" }),
    ).toBeInTheDocument();
    expect(menu.getByRole("menuitem", { name: "Settings" })).toHaveFocus();
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("menu")).toBeNull();
    expect(btn).toHaveFocus();
  });

  it("moves through the menu with the arrow keys and wraps around", async () => {
    signedIn(withName);
    renderApp(<App />, "/dashboard");
    await userEvent.click(
      await screen.findByRole("button", { name: /Account menu/ }),
    );
    const names = ["Settings", "Take the tour", "Sign out"];
    for (const n of names.slice(1)) {
      await userEvent.keyboard("{ArrowDown}");
      expect(screen.getByRole("menuitem", { name: n })).toHaveFocus();
    }
    await userEvent.keyboard("{ArrowDown}");
    expect(screen.getByRole("menuitem", { name: "Settings" })).toHaveFocus();
    await userEvent.keyboard("{ArrowUp}");
    expect(screen.getByRole("menuitem", { name: "Sign out" })).toHaveFocus();
  });

  it("closes when you click elsewhere", async () => {
    signedIn(withName);
    renderApp(<App />, "/dashboard");
    await userEvent.click(
      await screen.findByRole("button", { name: /Account menu/ }),
    );
    await userEvent.click(document.body);
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("signs out from the menu and goes to the sign-in page", async () => {
    let out = false;
    mockApi({
      "GET /api/me": () =>
        out
          ? {
              status: 401,
              json: {
                error: {
                  code: "unauthenticated",
                  message: "x",
                  request_id: "r",
                },
              },
            }
          : { json: withName },
      "POST /api/auth/logout": () => {
        out = true;
        return { json: { status: "ok" } };
      },
      "GET /api/notes": () => ({
        json: { role: "", content: "", updated_at: null },
      }),
      "GET /api/companies": () => ({ json: [] }),
      "GET /api/sessions": () => ({ json: { items: [], next_cursor: null } }),
    });
    renderApp(<App />, "/dashboard");
    await userEvent.click(
      await screen.findByRole("button", { name: /Account menu/ }),
    );
    await userEvent.click(screen.getByRole("menuitem", { name: "Sign out" }));
    await userEvent.click(
      within(await screen.findByRole("alertdialog")).getByRole("button", {
        name: "Sign out",
      }),
    );
    expect(
      await screen.findByRole("heading", { name: /^Welcome back/ }),
    ).toBeInTheDocument();
  });

  it("asks before signing out, and staying signed in changes nothing", async () => {
    const calls = mockApi({
      "GET /api/me": () => ({ json: withName }),
      "POST /api/auth/logout": () => ({ json: { status: "ok" } }),
      "GET /api/notes": () => ({
        json: { role: "", content: "", updated_at: null },
      }),
      "GET /api/companies": () => ({ json: [] }),
      "GET /api/sessions": () => ({ json: { items: [], next_cursor: null } }),
    });
    renderApp(<App />, "/dashboard");
    await userEvent.click(
      await screen.findByRole("button", { name: "Sign out" }),
    );
    const dialog = within(await screen.findByRole("alertdialog"));
    expect(dialog.getByText("Sign out?")).toBeInTheDocument();
    expect(calls.some((c) => c.key === "POST /api/auth/logout")).toBe(false);
    await userEvent.click(
      dialog.getByRole("button", { name: "Stay signed in" }),
    );
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(calls.some((c) => c.key === "POST /api/auth/logout")).toBe(false);
    // Escape closes it too
    await userEvent.click(screen.getByRole("button", { name: "Sign out" }));
    await screen.findByRole("alertdialog");
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(calls.some((c) => c.key === "POST /api/auth/logout")).toBe(false);
  });
});

describe("initials", () => {
  it.each([
    ["Jordan Reyes", "x@y.z", "JR"],
    ["  ada   king lovelace ", "", "AL"],
    ["Madonna", "", "MA"],
    [null, "tia@example.com", "T"],
    ["", "", "?"],
  ])("%j with %j is %j", async (name, email, expected) => {
    const { initials } = await import("./ProfileMenu");
    expect(initials(name, email)).toBe(expected);
  });
});

describe("the phone app's tab bar", () => {
  afterEach(() => {
    delete window.Capacitor;
  });

  it("shows five places in the phone app, the middle one being Auto-Apply", async () => {
    window.Capacitor = { isNativePlatform: () => true };
    signedIn({
      ...ME,
      onboarded: true,
      autoapply: true,
      startup_outreach: true,
    });
    renderApp(<App />, "/dashboard");
    const tabs = await screen.findByRole("navigation", { name: "Tabs" });
    const links = within(tabs).getAllByRole("link");
    expect(links.map((l) => l.getAttribute("aria-label"))).toEqual([
      "Home",
      "Startups",
      "Auto-Apply",
      "Profile",
    ]);
    expect(within(tabs).getByRole("link", { name: "Home" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    // the website's sidebar and search box are not part of the phone app
    expect(screen.queryByRole("link", { name: "Invite friends" })).toBeNull();
  });

  it("has no tab bar on the website", async () => {
    signedIn({ ...ME, onboarded: true });
    renderApp(<App />, "/dashboard");
    await screen.findAllByText(/Overview/);
    expect(screen.queryByRole("navigation", { name: "Tabs" })).toBeNull();
  });
});

describe("desktop stealth HUD", () => {
  afterEach(() => {
    delete (window as unknown as { interviewMeetDesktop?: unknown })
      .interviewMeetDesktop;
  });

  // Starting a session turns stealth mode on. The shell used to return early, before its other
  // hooks, when that happened: React then threw "Rendered fewer hooks than expected" and, with
  // nothing to catch it, the whole window went blank.
  it("keeps rendering when stealth mode turns on or off after the shell has mounted", async () => {
    signedIn();
    let report: (s: {
      active: boolean;
      clickThrough: boolean;
    }) => void = () => {};
    (
      window as unknown as { interviewMeetDesktop: unknown }
    ).interviewMeetDesktop = {
      isDesktop: true,
      platform: "win32",
      systemAudio: false,
      stealth: {
        enter: async () => {},
        exit: async () => {},
        setClickThrough: async () => {},
        // the shell mounts with stealth off, then the desktop app says it is on
        query: () =>
          new Promise((resolve) => (report = resolve as typeof report)),
        onStateChanged: () => () => {},
      },
    };
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    renderApp(<App />, "/dashboard");
    await screen.findByRole("navigation", { name: "Main" });

    report({ active: true, clickThrough: false });
    await waitFor(() =>
      expect(screen.queryByRole("navigation", { name: "Main" })).toBeNull(),
    );

    const hookErrors = errors.mock.calls.filter((c) =>
      String(c[0] ?? "")
        .concat(String(c[1] ?? ""))
        .match(/fewer hooks|more hooks|Minified React error #3(00|10)/),
    );
    expect(hookErrors).toEqual([]);
    // the page behind the shell is still on screen: not a blank window
    expect(document.body.textContent?.trim().length).toBeGreaterThan(0);
  });

  // Exiting the HUD flashed the normal page and then snapped back into the HUD, over and over:
  // the shell swapped a bare page for the full shell, which remounted the live session page, and
  // its on-mount effect turned stealth mode straight back on (and its cleanup stopped capture).
  it("never remounts the page when stealth mode turns on and off", async () => {
    signedIn();
    let push: (s: {
      active: boolean;
      clickThrough: boolean;
    }) => void = () => {};
    (
      window as unknown as { interviewMeetDesktop: unknown }
    ).interviewMeetDesktop = {
      isDesktop: true,
      platform: "win32",
      systemAudio: false,
      stealth: {
        enter: async () => {},
        exit: async () => {},
        setClickThrough: async () => {},
        query: async () => ({ active: false, clickThrough: false }),
        onStateChanged: (cb: typeof push) => {
          push = cb;
          return () => {};
        },
      },
    };
    const mounts = vi.fn();
    const unmounts = vi.fn();
    function Probe() {
      useEffect(() => {
        mounts();
        return unmounts;
      }, []);
      return <p>live page</p>;
    }
    // the stealth hook subscribes once, when its module loads: load it after the stub is in place
    vi.resetModules();
    const { Layout: FreshLayout } = await import("./Layout");
    renderApp(
      <Routes>
        <Route element={<FreshLayout />}>
          <Route path="/live" element={<Probe />} />
        </Route>
      </Routes>,
      "/live",
    );
    await screen.findByText("live page");
    expect(mounts).toHaveBeenCalledTimes(1);

    act(() => push({ active: true, clickThrough: false }));
    await waitFor(() =>
      expect(screen.queryByRole("navigation", { name: "Main" })).toBeNull(),
    );
    act(() => push({ active: false, clickThrough: false }));
    await screen.findByRole("navigation", { name: "Main" });
    act(() => push({ active: true, clickThrough: false }));
    act(() => push({ active: false, clickThrough: false }));

    expect(screen.getByText("live page")).toBeInTheDocument();
    expect(mounts).toHaveBeenCalledTimes(1);
    expect(unmounts).not.toHaveBeenCalled();
  });
});

describe("moving between pages", () => {
  it("opens the next page at its top, and keeps the place when going back", async () => {
    stubSupportedBrowser();
    mockApi({
      "GET /api/me": () => ({ json: { ...ME, onboarded: true } }),
    });
    const top = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
    renderApp(<App />, "/help");
    await userEvent.click(
      (await screen.findAllByRole("link", { name: "Settings" }))[0],
    );
    await waitFor(() => expect(top).toHaveBeenCalledWith(0, 0));
    top.mockClear();
    await userEvent.click(
      screen.getByRole("button", { name: "Back to the previous page" }),
    );
    await screen.findByRole("button", { name: "Take the tour" });
    expect(top).not.toHaveBeenCalled();
  });
});
