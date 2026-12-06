import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { PulseMark } from "./PulseMark";

describe("PulseMark", () => {
  it("PulseMark_Large_DrawsAFaintMarkAndALitCopyUnderATravellingMask", () => {
    const { container } = render(<PulseMark />);
    const svg = container.querySelector("svg");

    expect(svg).toHaveAttribute("aria-hidden", "true");
    expect(svg).toHaveClass("pulse-mark", "pulse-mark-large");
    expect(container.querySelector(".pulse-mark-ghost")?.querySelectorAll("path")).toHaveLength(3);
    expect(container.querySelector(".pulse-mark-lit")?.querySelectorAll("path")).toHaveLength(3);
    expect(container.querySelector("mask .pulse-mark-travel")).toHaveAttribute("pathLength", "100");
  });

  it("PulseMark_Small_KeepsTheMarksProportions", () => {
    const { container } = render(<PulseMark size="small" />);
    const svg = container.querySelector("svg");

    expect(svg).toHaveClass("pulse-mark-small");
    expect(svg).toHaveAttribute("width", "45");
    expect(svg).toHaveAttribute("height", "23");
  });

  it("PulseMark_TwoOnOnePage_EachMasksAndPaintsWithItsOwnIds", () => {
    const { container } = render(
      <>
        <PulseMark />
        <PulseMark size="small" />
      </>,
    );

    for (const svg of container.querySelectorAll("svg")) {
      const own = new Set([...svg.querySelectorAll("linearGradient, mask")].map((def) => `url(#${def.id})`));

      expect(own.has(svg.querySelector(".pulse-mark-lit")?.getAttribute("mask") ?? "")).toBe(true);

      for (const path of svg.querySelectorAll("g path")) {
        expect(own.has(path.getAttribute("fill") ?? "")).toBe(true);
      }
    }

    const ids = [...container.querySelectorAll("linearGradient, mask")].map((def) => def.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
