import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router";
import { describe, expect, it } from "vitest";

import { CountSpark, type CountStep } from "./CountSpark";
import { expectNoDeadMarks } from "./deadMarks";

const hourMs = 3_600_000;
const dayMs = 24 * hourMs;

/** Steps of the given counts, a step apart from 10:00 UTC on Nov 26. */
function stepsOf(values: number[], stepMs: number): CountStep[] {
  return values.map((value, index) => ({
    at: new Date(Date.UTC(2026, 10, 26, 10) + index * stepMs).toISOString(),
    value,
  }));
}

/** The address the router is at, for a test to read after a mark opens. */
function Where() {
  const location = useLocation();

  return <p data-testid="address">{`${location.pathname}${location.search}`}</p>;
}

/** Draws counts in a router, each step leading to its lines except the empty ones. */
function draw(shape: "bars" | "dots", values: number[], extra: Partial<Parameters<typeof CountSpark>[0]> = {}) {
  return render(
    <MemoryRouter>
      <CountSpark
        title="Lines like it"
        steps={stepsOf(values, shape === "bars" ? hourMs : dayMs)}
        stepMs={shape === "bars" ? hourMs : dayMs}
        shape={shape}
        format={(value) => `${value} ${value === 1 ? "line" : "lines"}`}
        step={(one) => ({ href: `/logs?from=${one.at}`, says: "Click to open those lines" })}
        {...extra}
      />
      <Where />
    </MemoryRouter>,
  );
}

describe("CountSpark", () => {
  it("CountSpark_Bars_DrawAMarkPerStepWithTheMarkedOneAndEmptyStepsAsStubs", () => {
    const { container } = draw("bars", [0, 2, 0, 5], { marked: 3, ends: ["10:00", "its hour"] });

    const bars = container.querySelectorAll("[data-mark=bar]");
    expect(bars).toHaveLength(4);
    expect(bars[3]).toHaveClass("marked");
    expect(bars[0]).toHaveClass("none");
    expect(bars[1]).not.toHaveClass("none");
    expect(bars[3]?.getAttribute("aria-label")).toBe("13:00–14:00: 5 lines. Click to open those lines");
    expect(screen.getByText("its hour")).toBeInTheDocument();
    expectNoDeadMarks(container);
  });

  it("CountSpark_Keyboard_StartsOnTheNewestStepMovesAndOpensWithEnter", () => {
    draw("bars", [1, 2, 3]);

    const surface = screen.getByRole("application", { name: "Lines like it: use the arrow keys to read each bar" });
    fireEvent.focus(surface);
    expect(screen.getByRole("status")).toHaveTextContent("12:00–13:00");
    expect(screen.getByRole("status")).toHaveTextContent("3 lines");

    fireEvent.keyDown(surface, { key: "ArrowLeft" });
    expect(screen.getByRole("status")).toHaveTextContent("2 lines");
    expect(screen.getByRole("status")).toHaveTextContent("Click to open those lines · Enter opens");

    fireEvent.keyDown(surface, { key: "Enter" });
    expect(screen.getByTestId("address")).toHaveTextContent("/logs?from=2026-11-26T11:00:00.000Z");
  });

  it("CountSpark_Pointer_ShowsTheStepUnderIt", () => {
    const { container } = draw("bars", [1, 4]);

    fireEvent.pointerEnter(container.querySelectorAll("[data-mark=bar]")[0] as Element, { pointerType: "mouse" });

    expect(screen.getByRole("status")).toHaveTextContent("1 line");
  });

  it("CountSpark_Dots_MarkTheChangeWithItsLabelAndSayItInTheReadout", () => {
    const { container } = draw("dots", [0, 0, 3, 6], { change: { index: 2, label: "2.3.1" }, marked: 3 });

    const dots = container.querySelectorAll("[data-mark=dot]");
    expect(dots).toHaveLength(4);
    expect(dots[2]).toHaveClass("change");
    expect(dots[2]?.getAttribute("aria-label")).toBe("11/28: 3 lines, 2.3.1. Click to open those lines");
    expect(container.querySelector(".ins-count-change")).toHaveTextContent("2.3.1");

    fireEvent.pointerEnter(dots[2] as Element, { pointerType: "mouse" });
    expect(screen.getByRole("status")).toHaveTextContent("2.3.1");
    expectNoDeadMarks(container);
  });

  it("CountSpark_StepWithoutLead_IsDrawnButNotALink", () => {
    const { container } = draw("dots", [0, 2], {
      step: (one) => (one.value === 0 ? null : { href: "/logs", says: "Open" }),
    });

    expect(container.querySelector("[data-mark=dot][data-lead=none]")).not.toBeNull();
    expect(container.querySelectorAll("[data-mark=dot][data-lead=href]")).toHaveLength(1);
    expectNoDeadMarks(container);
  });
});
