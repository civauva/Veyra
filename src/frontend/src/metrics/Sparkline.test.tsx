import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { expectNoDeadMarks } from "../ui/instruments";
import { Sparkline } from "./Sparkline";

const line = (values: (number | null)[]) => ({
  label: "p95",
  latest: values.at(-1) ?? null,
  points: values.map((value, index) => ({ at: new Date(Date.UTC(2026, 10, 10, 12, index)).toISOString(), value })),
});

describe("Sparkline", () => {
  it("Sparkline_Line_IsTheSharedSparkFilledUnderThePointsThatArrived", () => {
    // Five points over the 600 pixels a box measures where nothing is measured: x = 0, 150, 300, 450, 600.
    const { container } = render(<Sparkline line={line([null, null, 1, 2, 1])} color="red" />);

    const fill = container.querySelector("path.ins-spark-fill")?.getAttribute("d");

    expect(fill).toMatch(/^M300\.0 /);
    expect(screen.getByRole("img", { name: "p95: latest 1, highest 2" })).toBeInTheDocument();
    expectNoDeadMarks(container);
  });
});
