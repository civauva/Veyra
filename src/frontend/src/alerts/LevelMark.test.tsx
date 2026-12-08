import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { LevelMark } from "./LevelMark";

describe("LevelMark", () => {
  it.each([
    ["Critical", "bad"],
    ["Warning", "warn"],
    ["Advice", "advice"],
  ] as const)("draws a %s alert as a tinted square in its level's tone, with the level's icon", (level, tone) => {
    const { container } = render(<LevelMark level={level} />);
    const mark = container.querySelector(".level-mark");

    expect(mark).toHaveClass(tone);
    expect(mark).toHaveAttribute("aria-hidden", "true");
    expect(mark?.querySelector("svg")).not.toBeNull();
  });

  it("holds the alert's number instead of the icon where the list is numbered", () => {
    const { container } = render(<LevelMark level="Warning" n={3} />);
    const mark = container.querySelector(".level-mark");

    expect(mark).toHaveTextContent("3");
    expect(mark?.querySelector("svg")).toBeNull();
  });

  it("says a numbered mark's level in words to a screen reader, as its colour alone would not", () => {
    const { container } = render(<LevelMark level="Critical" n={1} />);

    expect(container.querySelector(".visually-hidden")).toHaveTextContent("Critical");
  });
});
