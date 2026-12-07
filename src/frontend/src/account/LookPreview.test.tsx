import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { lookIds } from "../api/looks";
import { LookPreview } from "./LookPreview";

describe("LookPreview", () => {
  it.each(lookIds)("LookPreview_%s_DrawsItsOwnMiniatureHiddenFromScreenReaders", (look) => {
    const { container } = render(<LookPreview look={look} />);

    const picture = container.querySelector("svg");
    expect(picture).toHaveClass("look-preview", `look-preview-${look}`);
    expect(picture).toHaveAttribute("aria-hidden", "true");
    expect(picture?.childElementCount).toBeGreaterThan(10);
  });

  it("LookPreview_Console_DrawsTheSidebarTilesAndCharts", () => {
    const { container } = render(<LookPreview look="console" />);

    expect(container.querySelector(".lp-side")).toBeInTheDocument();
    expect(container.querySelectorAll(".lp-tile")).toHaveLength(6);
    expect(container.querySelector(".lp-tile.critical")).toBeInTheDocument();
  });

  it("LookPreview_Forecast_DrawsTheStormAndTheHoursWithNowMarked", () => {
    const { container } = render(<LookPreview look="forecast" />);

    expect(container.querySelector(".lp-bolt")).toBeInTheDocument();
    expect(container.querySelectorAll(".lp-hour")).toHaveLength(9);
    expect(container.querySelector(".lp-hour.now")).toBeInTheDocument();
  });

  it("LookPreview_City_DrawsBuildingsWithOneOnFireAndOneGlowing", () => {
    const { container } = render(<LookPreview look="city" />);

    expect(container.querySelectorAll(".lp-building").length).toBeGreaterThan(6);
    expect(container.querySelectorAll(".lp-building.fire")).toHaveLength(1);
    expect(container.querySelectorAll(".lp-building.glow")).toHaveLength(2);
  });

  it("LookPreview_TwoAtOnce_KeepTheirGradientsApart", () => {
    const { container } = render(
      <>
        <LookPreview look="forecast" />
        <LookPreview look="forecast" />
      </>,
    );

    const ids = [...container.querySelectorAll("linearGradient, radialGradient")].map((one) => one.id);
    expect(ids.length).toBeGreaterThan(1);
    expect(new Set(ids).size).toBe(ids.length);

    for (const id of ids) {
      expect(container.querySelector(`[fill="url(#${id})"]`)).toBeInTheDocument();
    }
  });
});
