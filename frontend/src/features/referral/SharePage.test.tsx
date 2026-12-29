import { screen } from "@testing-library/react";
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
