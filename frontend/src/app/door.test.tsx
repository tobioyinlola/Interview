import { screen } from "@testing-library/react";

import { App } from "./App";
import { doorIsOpen, openDoor, setDoor } from "./door";
import {
  mockApi,
  renderApp,
  stubSupportedBrowser,
  UNAUTH,
} from "../test-utils";

const KEY = "k".repeat(32);

beforeEach(() => {
  setDoor(null);
  stubSupportedBrowser();
});
afterEach(() => vi.restoreAllMocks());

describe("the back office's private address", () => {
  it("opens only when the server knows the address", async () => {
    const calls = mockApi({ "POST /api/door": () => ({ status: 204 }) });
    expect(await openDoor(`/${KEY}/admin`)).toBe(`/${KEY}`);
    expect(doorIsOpen()).toBe(true);
    expect(calls[0].body).toEqual({ key: KEY });
  });

  it("stays shut for a wrong address", async () => {
    mockApi({ "POST /api/door": () => ({ status: 404 }) });
    expect(await openDoor(`/${KEY}`)).toBeUndefined();
    expect(doorIsOpen()).toBe(false);
  });

  it("asks nothing for an ordinary page", async () => {
    const calls = mockApi({});
    for (const p of ["/", "/admin", "/admin/login", "/auto-apply/applications"])
      expect(await openDoor(p)).toBeUndefined();
    expect(calls).toHaveLength(0);
  });

  it("the old address shows the website, and nothing about staff", async () => {
    mockApi({ "GET /api/me": () => UNAUTH });
    renderApp(<App />, "/admin/login", false);
    expect(
      (await screen.findAllByRole("link", { name: /sign in|log in/i })).length,
    ).toBeGreaterThan(0);
    expect(screen.queryByText(/staff/i)).toBeNull();
  });
});
