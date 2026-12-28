import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { App } from "../../app/App";
import { ME, mockApi, renderApp, stubSupportedBrowser } from "../../test-utils";

describe("interviews on request", () => {
  beforeEach(() => stubSupportedBrowser());

  it("lets someone ask, then says it is waiting", async () => {
    let access = "none";
    const ask = vi.fn(() => {
      access = "requested";
      return { json: { access } };
    });
    mockApi({
      "GET /api/me": () => ({ json: { ...ME, interview_access: access } }),
      "GET /api/companies": () => ({ json: [] }),
      "POST /api/interviews/request": ask,
    });
    renderApp(<App />, "/session/new");
    await userEvent.click(
      await screen.findByRole("button", { name: "Request an interview" }),
    );
    expect(await screen.findByText("Your request is in.")).toBeVisible();
    expect(ask).toHaveBeenCalledOnce();
    expect(
      screen.queryByRole("button", { name: /Start session/ }),
    ).not.toBeInTheDocument();
  });

  it("sends people from Companies to the same request", async () => {
    mockApi({
      "GET /api/me": () => ({ json: { ...ME, interview_access: "none" } }),
      "GET /api/companies": () => ({ json: [] }),
      "GET /api/notes": () => ({ json: { role: "", content: "" } }),
    });
    renderApp(<App />, "/companies");
    expect(
      await screen.findByRole("link", { name: "Request an interview" }),
    ).toHaveAttribute("href", "/session/new");
    expect(
      screen.queryByRole("button", { name: "Add a company" }),
    ).not.toBeInTheDocument();
  });
});
