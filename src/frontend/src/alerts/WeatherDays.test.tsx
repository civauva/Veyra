import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";

import { expectNoDeadMarks } from "../ui/instruments";
import { WeatherDays } from "./WeatherDays";

const days = [
  { date: "2026-11-09", count: 0, worst: null },
  { date: "2026-11-10", count: 2, worst: "Critical" as const },
];

describe("WeatherDays", () => {
  it("WeatherDays_DefaultLead_OpensTheDaysAlertsKeepingTheRange", () => {
    const { container } = render(
      <MemoryRouter initialEntries={["/?range=7d"]}>
        <WeatherDays days={days} />
      </MemoryRouter>,
    );

    const cells = screen.getAllByRole("listitem");
    expect(within(cells[1] as HTMLElement).getByRole("link")).toHaveAttribute(
      "href",
      "/alerts?day=2026-11-10&range=7d",
    );
    expect(within(cells[0] as HTMLElement).queryByRole("link")).toBeNull();
    expectNoDeadMarks(container);
  });
});
