import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { mockApi, renderApp } from "../../test-utils";
import { TestimonialCard } from "./TestimonialCard";

describe("TestimonialCard", () => {
  it("asks after an interview and sends what the person wrote", async () => {
    let sent: unknown = null;
    mockApi({
      "GET /api/autoapply/testimonial": () => ({
        json: { ask: true, mine: null },
      }),
      "PUT /api/autoapply/testimonial": (req: { body?: unknown }) => {
        sent = req.body;
        return { json: { quote: "x", display_name: "", allow_public: false } };
      },
    });
    renderApp(<TestimonialCard />);
    await userEvent.type(
      await screen.findByLabelText("Your experience"),
      "Two interviews in my first week.",
    );
    await userEvent.click(screen.getByRole("button", { name: "Send" }));
    await waitFor(() => expect(sent).not.toBeNull());
    expect(JSON.stringify(sent)).toContain("Two interviews");
  });

  it("stays quiet before the first interview", async () => {
    mockApi({
      "GET /api/autoapply/testimonial": () => ({
        json: { ask: false, mine: null },
      }),
    });
    const { container } = renderApp(<TestimonialCard />);
    await new Promise((r) => setTimeout(r, 20));
    expect(container).toBeEmptyDOMElement();
  });
});
