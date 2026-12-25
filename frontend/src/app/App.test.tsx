import { screen } from "@testing-library/react";

import { ME, mockApi, renderApp } from "../test-utils";
import { App } from "./App";

describe("App", () => {
  // jsdom has no getDisplayMedia, so to the app it is a phone or a browser like Safari.
  afterEach(() => vi.restoreAllMocks());

  it("opens in any browser, a phone's included", async () => {
    mockApi({ "GET /api/me": () => ({ json: ME }) });
    renderApp(<App />, "/dashboard");
    expect(
      await screen.findByRole("heading", { name: /^Hi/ }),
    ).toBeInTheDocument();
  });

  it.each(["/session/new", "/session/s1"])(
    "says what a live interview needs where the call cannot be heard (%s)",
    async (path) => {
      mockApi({ "GET /api/me": () => ({ json: ME }) });
      renderApp(<App />, path);
      expect(
        await screen.findByRole("heading", { name: /Interviews need Chrome/ }),
      ).toBeInTheDocument();
      expect(
        screen.getByRole("link", { name: "Past interviews" }),
      ).toHaveAttribute("href", "/sessions");
    },
  );

  it("still shows the landing and legal pages in any browser", () => {
    renderApp(<App />, "/terms");
    expect(screen.queryByText(/Interviews need/)).not.toBeInTheDocument();
  });
});
