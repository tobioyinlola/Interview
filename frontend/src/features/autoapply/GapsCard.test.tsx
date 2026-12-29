import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { mockApi, renderApp } from "../../test-utils";
import { GapsCard } from "./GapsCard";

const q = (key: string, question: string, over: object = {}) => ({
  key,
  question,
  help: "",
  control: "text",
  options: [],
  jobs: 4,
  unlocks: 4,
  companies: ["Acme"],
  ...over,
});
const three = {
  questions: [
    q("a", "Do you have a driving licence?", { control: "yesno" }),
    q("b", "What is your notice period?"),
    q("c", "How do you like to work?", {
      control: "choice",
      options: ["Office", "Home"],
    }),
  ],
  unlocks: 37,
  waiting: 40,
  more: 2,
};
const none = { questions: [], unlocks: 0, waiting: 0, more: 0 };

describe("GapsCard", () => {
  beforeEach(() => {
    // the test browser has no modal dialogs of its own
    HTMLDialogElement.prototype.showModal = function () {
      this.open = true;
    };
    HTMLDialogElement.prototype.close = function () {
      this.open = false;
    };
  });
  afterEach(() => {
    const p = HTMLDialogElement.prototype as Partial<HTMLDialogElement>;
    delete p.showModal;
    delete p.close;
  });

  it("asks one question at a time and sends the answers in one go", async () => {
    const sent: unknown[] = [];
    let left: object = three;
    mockApi({
      "GET /api/autoapply/gaps": () => ({ json: left }),
      "POST /api/autoapply/gaps": ({ body }) => {
        sent.push(body);
        left = none;
        return { json: { saved: 2, queued: 21, gaps: none } };
      },
    });
    const user = userEvent.setup();
    renderApp(<GapsCard />);
    expect(
      await screen.findByText("Answer 3 questions, unlock 37 jobs"),
    ).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Answer" }));
    expect(screen.getByText("Do you have a driving licence?")).toBeVisible();
    expect(screen.queryByText("What is your notice period?")).toBeNull();
    await user.click(screen.getByRole("button", { name: "Yes" }));
    await user.click(screen.getByRole("button", { name: "Skip" }));
    expect(sent).toEqual([]);
    await user.click(screen.getByRole("button", { name: "Home" }));
    expect(await screen.findByText("21 jobs unlocked")).toBeInTheDocument();
    expect(sent).toEqual([
      {
        answers: [
          { key: "a", value: "Yes" },
          { key: "c", value: "Home" },
        ],
      },
    ]);
    await user.click(screen.getByRole("button", { name: "Done" }));
    await waitFor(() => expect(screen.queryByText(/unlock/)).toBeNull());
  });

  it("keeps what was answered when it is closed early", async () => {
    const sent: unknown[] = [];
    mockApi({
      "GET /api/autoapply/gaps": () => ({ json: three }),
      "POST /api/autoapply/gaps": ({ body }) => {
        sent.push(body);
        return { json: { saved: 1, queued: 0, gaps: none } };
      },
    });
    const user = userEvent.setup();
    renderApp(<GapsCard />);
    await user.click(await screen.findByRole("button", { name: "Answer" }));
    await user.click(screen.getByRole("button", { name: "No" }));
    const sheet = screen.getByRole("dialog");
    sheet.dispatchEvent(new Event("cancel", { cancelable: true }));
    await waitFor(() =>
      expect(sent).toEqual([{ answers: [{ key: "a", value: "No" }] }]),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("shows nothing when no job is waiting", async () => {
    mockApi({ "GET /api/autoapply/gaps": () => ({ json: none }) });
    const { container } = renderApp(<GapsCard />);
    await new Promise((r) => setTimeout(r, 20));
    expect(container).toBeEmptyDOMElement();
  });
});
