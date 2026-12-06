import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { expectNoDeadMarks } from "./deadMarks";
import { HeatMap, type HeatColumn, type HeatRow } from "./HeatMap";

const columns: HeatColumn[] = [0, 1, 2].map((step) => ({
  from: new Date(Date.UTC(2026, 10, 26, 14, step * 3)).toISOString(),
  to: new Date(Date.UTC(2026, 10, 26, 14, step * 3 + 3)).toISOString(),
}));

const rows: HeatRow[] = [
  { key: "2s", label: "1–2 s" },
  { key: "1s", label: "0.5–1 s" },
];

const counts = [
  [96, 0, null],
  [400, 380, 12],
];

/** Draws the map; cells without data lead nowhere. */
function draw(onOpen = vi.fn(), onPick = vi.fn()) {
  return render(
    <HeatMap
      title="Every request's time"
      columns={columns}
      rows={rows}
      counts={counts}
      format={(count) => `${count} requests`}
      cell={(cell) =>
        cell.count === null
          ? null
          : { onOpen: () => onOpen(cell.row.key, cell.column.from), says: "Click to list them" }
      }
      describe={(cell) => (cell.count === 96 ? ["31% of these 3 minutes"] : [])}
      onPick={onPick}
    />,
  );
}

describe("HeatMap", () => {
  it("HeatMap_Cells_AreMarksShadedByCountAndNoneIsDead", () => {
    const { container } = draw();

    const cells = container.querySelectorAll("[data-mark=cell]");
    expect(cells).toHaveLength(6);
    expect(cells[2]).toHaveAttribute("data-lead", "none");
    expect(cells[1]).toHaveClass("ins-heat-0");
    expect(cells[3]).toHaveClass("ins-heat-6");
    expectNoDeadMarks(container);
  });

  it("HeatMap_Keyboard_MovesAlongTimeAndBetweenRowsAndOpensWithEnter", () => {
    const opened = vi.fn();
    draw(opened);
    const map = screen.getByRole("application", { name: "Every request's time: use the arrow keys to read each cell" });

    fireEvent.focus(map);
    expect(screen.getByRole("status")).toHaveTextContent("1–2 s");
    expect(screen.getByRole("status")).toHaveTextContent("96 requests");
    expect(screen.getByRole("status")).toHaveTextContent("31% of these 3 minutes");
    expect(screen.getByRole("status")).toHaveTextContent("Click to list them · Enter opens");

    fireEvent.keyDown(map, { key: "ArrowDown" });
    fireEvent.keyDown(map, { key: "ArrowRight" });
    expect(screen.getByRole("status")).toHaveTextContent("0.5–1 s");
    expect(screen.getByRole("status")).toHaveTextContent("380 requests");

    fireEvent.keyDown(map, { key: "Enter" });
    expect(opened).toHaveBeenCalledWith("1s", columns[1]?.from);

    fireEvent.keyDown(map, { key: "Escape" });
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("HeatMap_Touch_FirstTapOnTheCellFocusStartsOnReadsSecondTapOpens", () => {
    const opened = vi.fn();
    const { container } = draw(opened);
    const map = screen.getByRole("application");
    const first = container.querySelectorAll("[data-mark=cell]")[0] as Element;

    // A real tap is a press, then focus on the surface, then the click; focus alone is not the keyboard.
    fireEvent.pointerDown(map, { pointerType: "touch", button: 0 });
    fireEvent.focus(map);
    fireEvent.click(first);
    expect(opened).not.toHaveBeenCalled();
    expect(screen.getByRole("status")).toHaveTextContent("96 requests");

    fireEvent.click(first);
    expect(opened).toHaveBeenCalledWith("2s", columns[0]?.from);
  });

  it("HeatMap_CellWithoutData_SaysSoAndOpensNothing", () => {
    const opened = vi.fn();
    draw(opened);
    const map = screen.getByRole("application");

    fireEvent.focus(map);
    fireEvent.keyDown(map, { key: "End" });
    fireEvent.keyDown(map, { key: "ArrowUp" });

    expect(screen.getByRole("status")).toHaveTextContent("No data");
    expect(screen.getByRole("status")).not.toHaveTextContent("Enter opens");
    fireEvent.keyDown(map, { key: "Enter" });
    expect(opened).not.toHaveBeenCalled();
  });

  it("HeatMap_DragAcrossCells_PicksTheirTimeAndRows", () => {
    const picked = vi.fn();
    draw(vi.fn(), picked);
    const map = screen.getByRole("application");

    // A 600-pixel map: labels take 98 pixels, then three columns of about 167 pixels; rows are 50 pixels tall.
    fireEvent.pointerDown(map, { clientX: 120, clientY: 10, button: 0, pointerId: 1 });
    fireEvent.pointerMove(map, { clientX: 300, clientY: 60, pointerId: 1 });
    fireEvent.pointerUp(map, { clientX: 300, clientY: 60, pointerId: 1 });

    expect(picked).toHaveBeenCalledWith({ from: columns[0]?.from, to: columns[1]?.to, rows: ["2s", "1s"] });
  });

  it("HeatMap_Pick_OutlinesThePickedCells", () => {
    const { container } = render(
      <HeatMap
        title="Waits"
        columns={columns}
        rows={rows}
        counts={counts}
        format={String}
        cell={() => null}
        pick={{ from: columns[1]?.from ?? "", to: columns[2]?.to ?? "", rows: ["1s"] }}
      />,
    );

    expect(container.querySelector(".ins-picked-cells")).not.toBeNull();
  });
});
