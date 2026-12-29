import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { mockApi, renderApp } from "../../test-utils";
import { FormsPage } from "./FormsPage";

const counts = { seen: 90, human_check: 3, handed_over: 2, unknown: 0 };
const version = (over: object) => ({
  ...counts,
  id: "f1",
  system: "lever",
  host: "jobs.lever.co",
  version: 2,
  status: "trial",
  off: false,
  reason: "",
  confirmed: 2,
  refused: 1,
  questions: 11,
  median_seconds: 42,
  waiting: 0,
  updated_at: "2026-11-26T10:00:00Z",
  ...over,
});
const forms = {
  systems: [
    {
      ...counts,
      system: "lever",
      versions: 2,
      stopped: 1,
      confirmed: 38,
      refused: 2,
    },
  ],
  forms: [
    version({ id: "f0", version: 1, status: "suspended", waiting: 7 }),
    version({}),
  ],
  total: 2,
  read_ahead: 1200,
  read_today: 300,
};

describe("back office: forms", () => {
  it("shows a rate only when there is enough to go by, and stops one version", async () => {
    const put = vi.fn((sent: { body: unknown }) => ({
      sent,
      json: version({ off: true }),
    }));
    mockApi({
      "GET /api/admin/autoapply/forms": () => ({ json: forms }),
      "PUT /api/admin/autoapply/forms/f1": put,
    });
    renderApp(<FormsPage />, "/admin/auto-apply/forms");
    const systems = within(
      await screen.findByRole("table", { name: "By hiring system" }),
    );
    expect(systems.getByText("38 of 40 (95%)")).toBeInTheDocument();
    const table = within(screen.getByRole("table", { name: "Form versions" }));
    expect(table.getAllByText("2 of 3")).toHaveLength(2);
    expect(table.getByText("7 waiting")).toBeInTheDocument();
    expect(
      table.getByRole("button", { name: "Allow jobs.lever.co version 1" }),
    ).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText(/Reason/), "It moved");
    await userEvent.click(
      table.getByRole("button", { name: "Stop jobs.lever.co version 2" }),
    );
    await waitFor(() => expect(put).toHaveBeenCalled());
    expect(put.mock.calls[0][0].body).toEqual({
      off: true,
      reason: "It moved",
    });
  });
});
