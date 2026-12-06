import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router";
import { describe, expect, it } from "vitest";

import { expectNoDeadMarks } from "./deadMarks";
import { Spark, type SparkPoint } from "./Spark";

/** Points of the given values, a minute apart from 10:00 UTC. */
function pointsOf(values: (number | null)[]): SparkPoint[] {
  return values.map((value, index) => ({ at: new Date(Date.UTC(2026, 10, 26, 10, index)).toISOString(), value }));
}

/** The address the router is at, for a test to read after the spark opens. */
function Where() {
  const location = useLocation();

  return <p data-testid="address">{`${location.pathname}${location.search}`}</p>;
}

describe("Spark", () => {
  it("Spark_WithoutLead_IsADrawingNamedByItsFiguresThatTakesNoFocus", () => {
    const { container } = render(<Spark title="CPU" points={pointsOf([1, 3, 2])} format={(value) => `${value}%`} />);

    expect(screen.getByRole("img", { name: "CPU: latest 2%, highest 3%" })).toBeInTheDocument();
    expect(container.querySelector("a, button, [tabindex]")).toBeNull();
    expectNoDeadMarks(container);
  });

  it("Spark_Pointer_ShowsTheValueUnderIt", () => {
    const { container } = render(<Spark title="CPU" points={pointsOf([1, 3, 2])} format={(value) => `${value}%`} />);
    const surface = container.querySelector("[data-instrument=spark]") as HTMLElement;

    // The box measures 600 pixels where nothing is measured: the middle point is at 300.
    surface.getBoundingClientRect = () => ({ left: 0, top: 0, width: 600, height: 40 }) as DOMRect;
    fireEvent.pointerMove(surface, { clientX: 300 });

    const tip = screen.getByRole("status");
    expect(within(tip).getByText("3%")).toBeInTheDocument();

    fireEvent.pointerLeave(surface);
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("Spark_WithLead_IsOneLinkThatOpensIt", () => {
    const { container } = render(
      <MemoryRouter>
        <Spark
          title="Requests of orders-api"
          points={pointsOf([4, 8])}
          format={String}
          lead={{ href: "/services/orders-api", says: "Click to open the service" }}
        />
        <Where />
      </MemoryRouter>,
    );

    const link = screen.getByRole("link", {
      name: "Requests of orders-api: latest 8, highest 8. Click to open the service",
    });
    expect(link).toHaveAttribute("data-mark", "spark");

    fireEvent.focus(link);
    expect(screen.getByRole("status")).toHaveTextContent("Click to open the service · Enter opens");

    // Leaving it by the keyboard hides the value, as the pointer leaving does.
    fireEvent.blur(link);
    expect(screen.queryByRole("status")).toBeNull();
    fireEvent.focus(link);

    fireEvent.click(link);
    expect(screen.getByTestId("address")).toHaveTextContent("/services/orders-api");
    expectNoDeadMarks(container);
  });

  it("Spark_Gaps_FillOnlyUnderThePointsThatArrived", () => {
    // Five points over 600 pixels: x = 0, 150, 300, 450, 600. The first two are missing.
    const { container } = render(<Spark title="p95" points={pointsOf([null, null, 1, 2, 1])} format={String} filled />);

    const fill = container.querySelector("path.ins-spark-fill")?.getAttribute("d");

    expect(fill).toMatch(/^M300\.0 /);
    expect(fill).toMatch(/L600\.0 40 L300\.0 40 Z$/);
  });

  it("Spark_FewerThanTwoValues_SaysThereIsNoLine", () => {
    render(<Spark title="CPU" points={pointsOf([null, 2])} format={String} />);

    expect(screen.getByRole("img", { name: "CPU: no line yet" })).toBeInTheDocument();
  });
});
