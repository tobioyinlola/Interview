import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

import { render, screen } from "@testing-library/react";

import { Loading } from "./Loading";

const SRC = join(__dirname, "..");
const read = (p: string) => readFileSync(p, "utf8");

describe("the loading logo", () => {
  it("is on the page before any code runs, drawn exactly like the one that takes over", () => {
    const { container } = render(<Loading full label="Opening" />);
    const html = read(join(SRC, "../index.html"));
    const parts = [...container.querySelectorAll("path")];
    expect(parts).toHaveLength(2);
    for (const p of parts) {
      expect(html).toContain(p.getAttribute("d"));
      expect(html).toContain(`class="${p.getAttribute("class")}"`);
    }
    expect(screen.getByText("Opening")).toHaveClass("sr-only");
  });
});

describe("the brand colours", () => {
  it("has none of the old purples left in the interface", () => {
    const files = readdirSync(SRC, { recursive: true, encoding: "utf8" });
    const old = /#(7b47f3|9061f9|a78bfa|c4b5fd|ff5a3c)|123, 71, 243/i;
    const left = files.filter(
      (f) => /(?<!\.test)\.(tsx?|css)$/.test(f) && old.test(read(join(SRC, f))),
    );
    expect(left).toEqual([]);
  });
});
