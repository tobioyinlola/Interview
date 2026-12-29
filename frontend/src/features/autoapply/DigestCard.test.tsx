import { screen } from "@testing-library/react";

import { mockApi, renderApp } from "../../test-utils";
import { DigestCard } from "./DigestCard";

const digest = (over: object) => ({
  hours: 24,
  sent: 0,
  proven: 0,
  skipped: 0,
  failed: 0,
  waiting: 0,
  for_you: 0,
  sent_items: [],
  skipped_items: [],
  failed_items: [],
  ...over,
});

describe("DigestCard", () => {
  it("says what went out and why a role was skipped", async () => {
    mockApi({
      "GET /api/autoapply/digest": () => ({
        json: digest({
          sent: 3,
          proven: 2,
          skipped: 1,
          skipped_items: [
            {
              company: "Acme",
              title: "PM",
              reason: "The form asks something your profile cannot answer",
            },
          ],
        }),
      }),
    });
    renderApp(<DigestCard />);
    expect(await screen.findByText(/skipped, and why/i)).toBeInTheDocument();
    expect(screen.getByText(/PM at Acme/)).toBeInTheDocument();
    expect(
      screen.getByText(/2 of 3 have proof of delivery/),
    ).toBeInTheDocument();
  });

  it("keeps the ones not known to have arrived out of the number sent", async () => {
    mockApi({
      "GET /api/autoapply/digest": () => ({ json: digest({ checking: 2 }) }),
    });
    renderApp(<DigestCard />);
    expect(
      await screen.findByText("2 more: checking they arrived."),
    ).toBeInTheDocument();
    expect(screen.getByText(/0/, { selector: "strong:first-child" }));
  });

  it("shows nothing on a quiet day", async () => {
    mockApi({ "GET /api/autoapply/digest": () => ({ json: digest({}) }) });
    const { container } = renderApp(<DigestCard />);
    await new Promise((r) => setTimeout(r, 20));
    expect(container).toBeEmptyDOMElement();
  });
});
