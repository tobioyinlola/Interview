import { render, screen } from "@testing-library/react";

import { AnswerBody } from "./AnswerBody";
import { splitAnswer } from "./splitAnswer";

const CODE = "def f(x):\n    return x + 1";

describe("splitAnswer", () => {
  it("separates the words from a code block, and keeps the language", () => {
    expect(
      splitAnswer(`Add one.\n\`\`\`python\n${CODE}\n\`\`\`\nComplexity: O(1)`),
    ).toEqual([
      { kind: "text", text: "Add one." },
      { kind: "code", lang: "python", code: CODE, open: false },
      { kind: "text", text: "Complexity: O(1)" },
    ]);
  });

  it("shows a block that is still being written as code", () => {
    expect(splitAnswer("Plan.\n```go\nfunc a() {")).toEqual([
      { kind: "text", text: "Plan." },
      { kind: "code", lang: "go", code: "func a() {", open: true },
    ]);
  });
});

describe("AnswerBody", () => {
  it("renders a plain answer as plain text", () => {
    render(<AnswerBody text="Lead with the result." />);
    expect(screen.getByText("Lead with the result.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Copy" })).toBeNull();
  });

  it("puts code in a box with a button that copies exactly the code", async () => {
    const write = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText: write } });
    render(<AnswerBody text={`Add one.\n\`\`\`python\n${CODE}\n\`\`\``} />);
    expect(screen.getByText("python")).toBeInTheDocument();
    screen.getByRole("button", { name: "Copy" }).click();
    expect(write).toHaveBeenCalledWith(CODE);
    expect(await screen.findByRole("button", { name: "Copied" })).toBeVisible();
  });

  it("offers no copy button while the code is still arriving", () => {
    render(<AnswerBody text={"Plan.\n```python\ndef f("} />);
    expect(screen.queryByRole("button", { name: "Copy" })).toBeNull();
  });
});
