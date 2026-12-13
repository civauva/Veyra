import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";

import { DayGrid, type GridDay } from "./DayGrid";
import { expectNoDeadMarks } from "./deadMarks";

const days: GridDay[] = [
  { date: "2026-11-08", state: "ok", count: 0, words: "all backups ran" },
  { date: "2026-11-09", state: "critical", count: 2, words: "2 backups failed" },
  { date: "2026-11-10", state: "warning", count: 1, words: "1 backup late" },
];

/** Draws the grid; days without anything to list lead nowhere. */
function draw() {
  return render(
    <MemoryRouter>
      <DayGrid
        title="Backups per day"
        days={days}
        day={(day) => (day.count === 0 ? null : { href: `/backups?day=${day.date}`, says: "Click to list them" })}
      />
    </MemoryRouter>,
  );
}

describe("DayGrid", () => {
  it("DayGrid_Days_AreNamedCellsColouredByStateTodayLast", () => {
    const { container } = draw();

    const cells = screen.getAllByRole("listitem");
    expect(cells).toHaveLength(3);
    expect(cells[1]).toHaveAccessibleName("2026-11-09: 2 backups failed");
    expect(cells[1]).toHaveClass("ins-state-critical");
    expect(cells[2]).toHaveClass("today");
    expect(cells[2]).toHaveTextContent("Now");
    expect(cells[0]).toHaveTextContent("8");
    expect(within(cells[1] as HTMLElement).getByRole("link")).toHaveAttribute("href", "/backups?day=2026-11-09");
    expect(within(cells[0] as HTMLElement).queryByRole("link")).toBeNull();
    expectNoDeadMarks(container);
  });

  it("DayGrid_AWeekOrLess_SitsInOneRow", () => {
    const { container } = draw();

    expect(container.querySelector(".ins-day-list")).toHaveClass("ins-day-list-week");
  });

  it("DayGrid_Selected_MarksThePickedDay", () => {
    render(
      <MemoryRouter>
        <DayGrid title="Alerts per day" days={days} day={() => null} selected="2026-11-09" />
      </MemoryRouter>,
    );

    const cells = screen.getAllByRole("listitem");
    expect(cells[1]).toHaveClass("picked");
    expect(cells[1]).toHaveAttribute("aria-current", "date");
    expect(cells[0]).not.toHaveClass("picked");
    expect(cells[0]).not.toHaveAttribute("aria-current");

    // The keyboard's readout says it too.
    fireEvent.focus(screen.getByRole("group", { name: /^Alerts per day: use the arrow keys/ }));
    fireEvent.keyDown(screen.getByRole("group", { name: /^Alerts per day: use the arrow keys/ }), { key: "ArrowLeft" });
    expect(screen.getByRole("status")).toHaveTextContent("Mon, Nov 9 · picked");
    fireEvent.keyDown(screen.getByRole("group", { name: /^Alerts per day: use the arrow keys/ }), { key: "ArrowLeft" });
    expect(screen.getByRole("status")).not.toHaveTextContent("picked");
  });

  it("DayGrid_Keyboard_ReadsEachDayAndSaysWhatAClickOpens", () => {
    draw();
    const grid = screen.getByRole("group", { name: "Backups per day: use the arrow keys to read each day" });

    fireEvent.focus(grid);
    expect(screen.getByRole("status")).toHaveTextContent("Tue, Nov 10");
    expect(screen.getByRole("status")).toHaveTextContent("1 backup late");
    expect(screen.getByRole("status")).toHaveTextContent("Click to list them · Enter opens");

    fireEvent.keyDown(grid, { key: "Home" });
    expect(screen.getByRole("status")).toHaveTextContent("all backups ran");
    expect(screen.getByRole("status")).not.toHaveTextContent("Enter opens");

    fireEvent.keyDown(grid, { key: "Escape" });
    expect(screen.queryByRole("status")).toBeNull();
  });
});
