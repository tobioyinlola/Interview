import { render, screen } from "@testing-library/react";

import html from "../../index.html?raw";
import { Loading } from "./Loading";

const SOURCES = import.meta.glob<string>("../**/*.{ts,tsx,css}", {
  query: "?raw",
  import: "default",
  eager: true,
});

describe("the loading logo", () => {
  it("is on the page before any code runs, drawn exactly like the one that takes over", () => {
    const { container } = render(<Loading full label="Opening" />);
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
    const files = Object.entries(SOURCES).filter(
      ([path]) => !path.includes(".test."),
    );
    expect(files.length).toBeGreaterThan(100);
    expect(
      files.some(([path, text]) => path.endsWith("index.css") && text),
    ).toBe(true);
    const old = /#(7b47f3|9061f9|a78bfa|c4b5fd|ff5a3c)|123, 71, 243/i;
    const left = files.filter(([, text]) => old.test(text)).map(([p]) => p);
    expect(left).toEqual([]);
  });
});
