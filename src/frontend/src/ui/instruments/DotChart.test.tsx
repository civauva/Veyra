import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { expectNoDeadMarks } from "./deadMarks";
import { DotChart, type Dot } from "./DotChart";

const dots: Dot[] = [
  { id: "a", at: "2026-11-26T10:00:00.000Z", value: 120, tone: "ok" },
  { id: "b", at: "2026-11-26T10:30:00.000Z", value: 3900, tone: "slow", detail: "instance orders-api-2 · 46 spans" },
  { id: "c", at: "2026-11-26T10:45:00.000Z", value: 800, tone: "failed" },
];

/** Draws the three dots between 10:00 and 11:00, the failed one leading nowhere. */
function draw(onOpen = vi.fn(), onPick = vi.fn()) {
  return render(
    <DotChart
      title="Request durations"
      summary="3 requests, 1 failed"
      dots={dots}
      from="2026-11-26T10:00:00.000Z"
      to="2026-11-26T11:00:00.000Z"
      line={{ value: 400, label: "p95" }}
      dot={(dot) => (dot.id === "c" ? null : { onOpen: () => onOpen(dot.id), says: "Click to open the trace" })}
      onPick={onPick}
    />,
  );
}

describe("DotChart", () => {
  it("DotChart_Dots_AreMarksAndTheOneWithoutALeadIsNotFocusable", () => {
    const { container } = draw();

    expect(screen.getByRole("img", { name: "3 requests, 1 failed" })).toBeInTheDocument();
    expect(container.querySelectorAll("[data-mark=dot]")).toHaveLength(3);
    expect(screen.getAllByRole("button", { name: /Click to open the trace$/ })).toHaveLength(2);
    expect(container.querySelector("[data-mark=dot][data-lead=none]")).not.toHaveAttribute("tabindex");
    expectNoDeadMarks(container);
  });

  it("DotChart_Keyboard_MovesBetweenDotsReadsThemAndOpensWithEnter", () => {
    const opened = vi.fn();
    draw(opened);

    const plot = screen.getByRole("application", { name: "Request durations: use the arrow keys to read each dot" });
    fireEvent.focus(plot);
    expect(screen.getByRole("status")).toHaveTextContent(/10:45 · 800 ms · Failed/);
    expect(screen.getByRole("status")).not.toHaveTextContent("Enter opens");

    fireEvent.keyDown(plot, { key: "ArrowLeft" });
    expect(screen.getByRole("status")).toHaveTextContent(/10:30 · 3\.90 s · Slow/);
    expect(screen.getByRole("status")).toHaveTextContent("instance orders-api-2 · 46 spans");
    expect(screen.getByRole("status")).toHaveTextContent("Click to open the trace · Enter opens");
    expect(plot).toHaveAttribute("aria-activedescendant");

    fireEvent.keyDown(plot, { key: "Enter" });
    expect(opened).toHaveBeenCalledWith("b");

    fireEvent.keyDown(plot, { key: "Escape" });
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("DotChart_Click_OpensTheDot", () => {
    const opened = vi.fn();
    draw(opened);

    fireEvent.click(screen.getByRole("button", { name: /3\.90 s, Slow\. Click to open the trace/ }));

    expect(opened).toHaveBeenCalledWith("b");
  });

  it("DotChart_Touch_FirstTapReadsSecondTapOpens", () => {
    const opened = vi.fn();
    draw(opened);
    const plot = screen.getByRole("application");
    const dot = screen.getByRole("button", { name: /3\.90 s/ });

    // A real tap is a press, then focus on the surface, then the click.
    fireEvent.pointerDown(plot, { pointerType: "touch", button: 0 });
    fireEvent.focus(plot);
    fireEvent.click(dot);
    expect(opened).not.toHaveBeenCalled();
    expect(screen.getByRole("status")).toHaveTextContent("3.90 s");

    fireEvent.click(dot);
    expect(opened).toHaveBeenCalledWith("b");
  });

  it("DotChart_DragBox_PicksATimeSpanAndADurationBand", () => {
    const picked = vi.fn();
    draw(vi.fn(), picked);
    const plot = screen.getByRole("application");

    fireEvent.pointerDown(plot, { clientX: 100, clientY: 20, button: 0, pointerId: 1 });
    fireEvent.pointerMove(plot, { clientX: 400, clientY: 150, pointerId: 1 });
    fireEvent.pointerUp(plot, { clientX: 400, clientY: 150, pointerId: 1 });

    const pick = picked.mock.calls[0]?.[0];
    expect(Date.parse(pick.from)).toBeLessThan(Date.parse(pick.to));
    expect(pick.low).toBeLessThan(pick.high);
    expect(Date.parse(pick.from)).toBeGreaterThanOrEqual(Date.parse("2026-11-26T10:00:00.000Z"));
  });

  it("DotChart_Lowest_StartsTheAxisThereAndLongRunsGetHourTicks", () => {
    // Job runs take minutes to hours; an axis from below 1 ms would squeeze them into its top.
    render(
      <DotChart
        title="Run durations"
        dots={[
          { id: "a", at: "2026-11-26T02:00:00.000Z", value: 2_412_000, tone: "ok" },
          { id: "b", at: "2026-11-26T03:00:00.000Z", value: 1_400_000, tone: "ok" },
        ]}
        from="2026-11-26T00:00:00.000Z"
        to="2026-11-26T06:00:00.000Z"
        format={(ms) => `${ms / 60_000} min`}
        lowest={700_000}
        dot={() => null}
      />,
    );

    const ticks = [...document.querySelectorAll(".chart-axis.value")].map((tick) => tick.textContent);
    expect(ticks).toEqual(["30 min", "60 min"]);
  });

  it("DotChart_LongValueLabels_WidenTheAxisSoTheyShowWhole", () => {
    render(
      <DotChart
        title="Run durations"
        dots={dots}
        from="2026-11-26T10:00:00.000Z"
        to="2026-11-26T11:00:00.000Z"
        format={(ms) => `${ms} milliseconds`}
        dot={() => null}
      />,
    );

    const labels = [...document.querySelectorAll(".chart-axis.value")];
    // "10000 milliseconds" is 18 characters: the axis is wider than its usual 52 pixels.
    expect(Number(labels.at(-1)?.getAttribute("x"))).toBeGreaterThan(100);
  });
});
