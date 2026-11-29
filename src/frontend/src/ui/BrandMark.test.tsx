import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { BrandMark } from "./BrandMark";

describe("BrandMark", () => {
  it("BrandMark_Lockup_DrawsTheRibbonAndAWordmarkInTheTextColour", () => {
    const { container } = render(<BrandMark height={34} />);
    const svg = container.querySelector("svg");

    expect(svg).toHaveAttribute("aria-hidden", "true");
    expect(svg).toHaveAttribute("height", "34");
    expect(svg).toHaveAttribute("width", "135");
    expect(container.querySelectorAll("path")).toHaveLength(4);
    expect(container.querySelector('path[fill="currentColor"]')).not.toBeNull();
  });

  it("BrandMark_Mark_DrawsTheRibbonAlone", () => {
    const { container } = render(<BrandMark variant="mark" height={20} />);

    expect(container.querySelectorAll("path")).toHaveLength(3);
    expect(container.querySelector('path[fill="currentColor"]')).toBeNull();
  });

  it("BrandMark_TwoOnOnePage_EachPaintsWithItsOwnGradients", () => {
    const { container } = render(
      <>
        <BrandMark />
        <BrandMark variant="mark" />
      </>,
    );
    const ids = [...container.querySelectorAll("linearGradient")].map((gradient) => gradient.id);

    expect(ids).toHaveLength(6);
    expect(new Set(ids).size).toBe(6);
    // Every fill names a gradient of its own picture.
    for (const svg of container.querySelectorAll("svg")) {
      const own = new Set([...svg.querySelectorAll("linearGradient")].map((gradient) => `url(#${gradient.id})`));

      for (const path of svg.querySelectorAll('path:not([fill="currentColor"])')) {
        expect(own.has(path.getAttribute("fill") ?? "")).toBe(true);
      }
    }
  });
});
