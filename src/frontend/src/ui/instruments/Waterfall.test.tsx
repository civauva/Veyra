import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { expectNoDeadMarks } from "./deadMarks";
import { Waterfall, type WaterfallRow, type WaterfallSpan } from "./Waterfall";

const start = Date.parse("2026-11-26T14:12:08.000Z");

/** A span row from 0 at the trace's start, in milliseconds. */
function spanOf(
  spanId: string,
  name: string,
  from: number,
  to: number,
  depth: number,
  extra: Partial<WaterfallSpan> = {},
) {
  return {
    kind: "span",
    key: spanId,
    spanId,
    name,
    who: "orders-api",
    color: "#2f6fd6",
    start: start + from,
    end: start + to,
    depth,
    time: `${to - from} ms`,
    ...extra,
  } satisfies WaterfallSpan;
}

/** Draws a trace of 3.9 s: the root, a charge on the critical path that failed, and a folded row of reads. */
function draw(onSelect = vi.fn(), onToggle = vi.fn()) {
  const rows: WaterfallRow[] = [
    spanOf("root", "POST /orders", 0, 3900, 0, {
      critical: true,
      twist: { open: true, label: "Hide the 2 spans under POST /orders", onToggle },
    }),
    spanOf("charge", "Charge, try 1", 720, 1720, 1, { critical: true, failed: true, exceptions: [start + 1700] }),
    spanOf("reads", "Invoices by customer", 300, 520, 1, {
      folded: true,
      badges: <small className="ins-wf-count">×12</small>,
    }),
    { kind: "note", key: "more", depth: 2, content: <button type="button">Show 7 more</button> },
  ];

  return render(
    <Waterfall
      rows={rows}
      start={start}
      durationMs={3900}
      selected="charge"
      span={(row) =>
        row.spanId === "reads" ? null : { onOpen: () => onSelect(row.spanId), says: "Click to show the span" }
      }
    />,
  );
}

describe("Waterfall", () => {
  it("Waterfall_Rows_MarkTheCriticalPathTheChosenSpanAndTheFoldedRow", () => {
    const { container } = draw();

    const list = screen.getByRole("list", { name: "Spans" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(4);
    expect(within(list).getAllByTitle("On the critical path")).toHaveLength(2);
    expect(within(list).getByRole("button", { name: "Charge, try 1" })).toHaveAttribute("aria-pressed", "true");
    expect(container.querySelector('[data-span="charge"]')).toHaveClass("selected", "failed");
    expect(container.querySelector('[data-span="charge"] .ins-wf-bar')).toHaveClass("critical", "failed");
    expect(container.querySelector('[data-span="reads"] .ins-wf-bar')).toHaveClass("folded");
    expect(container.querySelectorAll(".ins-wf-exception")).toHaveLength(1);
    expect(within(list).getByText("×12")).toBeVisible();
    expect(within(list).queryByRole("button", { name: "Invoices by customer" })).toBeNull();
    expectNoDeadMarks(container);
  });

  it("Waterfall_Keyboard_MovesBetweenSpansTogglesTwistsAndOpens", () => {
    const opened = vi.fn();
    const toggled = vi.fn();
    draw(opened, toggled);
    const root = screen.getByRole("button", { name: "POST /orders" });
    const charge = screen.getByRole("button", { name: "Charge, try 1" });

    expect(charge).toHaveAttribute("tabindex", "0");
    expect(root).toHaveAttribute("tabindex", "-1");
    charge.focus();
    fireEvent.keyDown(charge, { key: "ArrowUp" });
    expect(root).toHaveFocus();

    fireEvent.keyDown(root, { key: "ArrowLeft" });
    expect(toggled).toHaveBeenCalledTimes(1);

    fireEvent.click(root);
    expect(opened).toHaveBeenCalledWith("root");
  });

  it("Waterfall_PointerOnARow_ReadsItsStartDurationAndWhatAClickOpens", () => {
    draw();

    fireEvent.pointerEnter(screen.getByRole("button", { name: "Charge, try 1" }).closest("li") as HTMLElement);

    const tip = screen.getByRole("status");
    expect(tip).toHaveTextContent("Charge, try 1");
    expect(tip).toHaveTextContent("Starts at+720 ms");
    expect(tip).toHaveTextContent("Took1000 ms");
    expect(tip).toHaveTextContent("Click to show the span · Enter opens");
  });

  it("Waterfall_Minimap_ZoomsTheTimelineAndResetsIt", () => {
    const { container } = draw();
    const window = screen.getByRole("slider", { name: /Zoom the waterfall/ });

    fireEvent.keyDown(window, { key: "ArrowUp" });

    expect(screen.getByText(/^Zoomed to 390 ms–3\.51 s$/)).toBeVisible();
    const bar = container.querySelector('[data-span="root"] .ins-wf-bar') as HTMLElement;
    expect(Number.parseFloat(bar.style.left)).toBe(0);

    fireEvent.click(screen.getByRole("button", { name: "Reset zoom" }));
    expect(screen.getByText("Drag across to zoom")).toBeVisible();
  });

  it("Waterfall_ParentBar_ShowsTheTimeItWaitedOnItsChildrenAndItsOwnWork", () => {
    const { container } = draw();

    // The root waited on the charge (720-1720) and the reads (300-520): two waits, 1.22 s; its own work the rest.
    expect(container.querySelectorAll('[data-span="root"] .ins-wf-wait')).toHaveLength(2);
    expect(container.querySelectorAll('[data-span="charge"] .ins-wf-wait')).toHaveLength(0);

    fireEvent.pointerEnter(container.querySelector('[data-span="root"]') as Element);
    expect(screen.getByRole("status")).toHaveTextContent("Own work");
    expect(screen.getByRole("status")).toHaveTextContent("2.68 s");
  });

  it("Waterfall_FailedBar_EndsInAMark", () => {
    const { container } = draw();

    expect(container.querySelector('[data-span="charge"] .ins-wf-end')).not.toBeNull();
    expect(container.querySelector('[data-span="root"] .ins-wf-end')).toBeNull();
  });

  it("Waterfall_Moments_AreDrawnOnTheAxisAndAcrossTheRows", () => {
    const { container } = render(
      <Waterfall
        rows={[spanOf("root", "POST /orders", 0, 3900, 0), spanOf("charge", "Charge", 720, 1720, 1)]}
        start={start}
        durationMs={3900}
        selected={null}
        moments={[{ at: start + 1720, label: "Cancelled by the caller", tone: "warning" }]}
        span={() => null}
      />,
    );

    expect(screen.getByText("Cancelled by the caller")).toBeInTheDocument();
    expect(container.querySelectorAll(".ins-wf-rows .ins-wf-moment.warning")).toHaveLength(2);
  });
});
