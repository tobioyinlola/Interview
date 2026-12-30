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

  it("does not lose the answers when they could not be saved", async () => {
    const sent: { answers: unknown[] }[] = [];
    mockApi({
      "GET /api/autoapply/gaps": () => ({ json: three }),
      "POST /api/autoapply/gaps": ({ body }) => {
        sent.push(body as { answers: unknown[] });
        return sent.length === 1
          ? {
              status: 500,
              json: { error: { code: "oops", message: "Try again." } },
            }
          : { json: { saved: 3, queued: 3, gaps: none } };
      },
    });
    const user = userEvent.setup();
    renderApp(<GapsCard />);
    await user.click(await screen.findByRole("button", { name: "Answer" }));
    await user.click(screen.getByRole("button", { name: "Yes" }));
    await user.type(screen.getByRole("textbox"), "Two weeks");
    await user.click(screen.getByRole("button", { name: "Next" }));
    await user.click(screen.getByRole("button", { name: "Home" }));
    await screen.findByRole("alert");
    await user.keyboard("{Escape}");
    screen.getByRole("dialog").dispatchEvent(new Event("cancel"));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await user.click(screen.getByRole("button", { name: "Answer" }));
    await user.click(screen.getByRole("button", { name: "Home" }));
    expect(await screen.findByText("3 jobs unlocked")).toBeInTheDocument();
    expect(sent[1].answers).toHaveLength(3);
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

  const open = async (questions: object[], sent: unknown[] = []) => {
    mockApi({
      "GET /api/autoapply/gaps": () => ({
        json: { questions, unlocks: 1, waiting: 1, more: 0 },
      }),
      "POST /api/autoapply/gaps": ({ body }) => {
        sent.push(body);
        return { json: { saved: 1, queued: 1, gaps: none } };
      },
    });
    const user = userEvent.setup();
    renderApp(<GapsCard />);
    await user.click(await screen.findByRole("button", { name: "Answer" }));
    return user;
  };
  const posting = {
    id: "p",
    title: "Product Manager",
    company: "Motive",
    region: "Lagos",
    salary_min: 90000,
    salary_max: null,
    salary_currency: "USD",
    salary_period: "year",
  };

  it("lets several be picked, as many as the employer asks for, with the note and the job", async () => {
    const sent: unknown[] = [];
    const user = await open(
      [
        q("a", "What matters most to you?", {
          control: "choice",
          options: ["Growth", "Pay", "Remote", "Culture"],
          note: "Select your top 2.",
          multi: true,
          pick_min: 2,
          pick_max: 2,
          jobs: 1,
          asked_by: [{ application_id: "x", posting }],
          about: "You will look after our maps.",
        }),
      ],
      sent,
    );
    expect(
      screen.getByText(/Product Manager at Motive · Lagos/),
    ).toBeInTheDocument();
    expect(screen.getByText("Select your top 2.")).toBeInTheDocument();
    expect(
      screen.getByText("You will look after our maps."),
    ).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Pay" }));
    const save = screen.getByRole("button", { name: "Save" });
    expect(save).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Culture" }));
    expect(screen.getByText("Choose 2 · 2 chosen")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Growth" })).toBeDisabled();
    await user.click(save);
    expect(sent).toEqual([{ answers: [{ key: "a", value: "Pay;Culture" }] }]);
  });

  it("shows every choice of a long list, and narrows it", async () => {
    const options = Array.from({ length: 30 }, (_, i) => `Place ${i + 1}`);
    const user = await open([q("a", "Where?", { control: "choice", options })]);
    expect(screen.getAllByRole("button", { name: /^Place/ })).toHaveLength(30);
    await user.type(
      screen.getByRole("searchbox", { name: "Search the choices" }),
      "place 27",
    );
    expect(screen.getAllByRole("button", { name: /^Place/ })).toHaveLength(1);
  });

  it("asks for a few words after yes, and shows the answer a question leans on", async () => {
    const sent: unknown[] = [];
    const user = await open(
      [
        q("a", "Do you write SQL yourself? Please elaborate.", {
          control: "yesno",
          details: true,
        }),
        q("b", "If yes to the previous question, which permit?", {
          may_not_apply: true,
          after: [{ question: "Do you need a visa?", answer: "No" }],
        }),
      ],
      sent,
    );
    await user.click(screen.getByRole("button", { name: "Yes" }));
    await user.type(screen.getByLabelText("Say a little more"), "Every day");
    await user.click(screen.getByRole("button", { name: "Next" }));
    expect(screen.getByText("You said: No")).toBeInTheDocument();
    await user.click(
      screen.getByRole("button", { name: "Does not apply to me" }),
    );
    expect(sent).toEqual([
      {
        answers: [
          { key: "a", value: "Yes. Every day" },
          { key: "b", value: "N/A" },
        ],
      },
    ]);
  });

  it("takes a date from a calendar, a month, or how soon they can start", async () => {
    const sent: unknown[] = [];
    const user = await open(
      [
        q("a", "When did you graduate?", { date: "month" }),
        q("b", "When can you start?", { date: "day", soon: true }),
        q("c", "What day is your visa until?", { date: "day" }),
      ],
      sent,
    );
    await user.selectOptions(screen.getByLabelText("Month"), "July");
    expect(screen.getByRole("button", { name: "Next" })).toBeDisabled();
    await user.selectOptions(screen.getByLabelText("Year"), "2019");
    await user.click(screen.getByRole("button", { name: "Next" }));
    await user.click(screen.getByRole("button", { name: "In 2 weeks" }));
    await user.click(screen.getByRole("button", { name: "Next" }));
    await user.type(screen.getByLabelText("Pick a date"), "2027-01-15");
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(sent).toEqual([
      {
        answers: [
          { key: "a", value: "July 2019" },
          { key: "b", value: "In 2 weeks" },
          { key: "c", value: "15 January 2027" },
        ],
      },
    ]);
  });
});
