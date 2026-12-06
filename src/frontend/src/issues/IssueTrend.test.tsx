import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";

import { expectNoDeadMarks } from "../ui/instruments";
import { IssueTrend } from "./IssueTrend";

const window = { from: "2026-11-09T00:00:00.000Z", to: "2026-11-09T04:00:00.000Z" };

describe("IssueTrend", () => {
  it("IssueTrend_OverItsWindow_IsAChartWhosePartsOpenTheirErrors", () => {
    const { container } = render(
      <MemoryRouter>
        <IssueTrend
          points={[0, 2, 5, 1]}
          label="Errors over the range"
          window={window}
          query="service:payments-gateway type:TimeoutException"
        />
      </MemoryRouter>,
    );

    expect(screen.getByRole("application", { name: /^Errors over the range/ })).toBeInTheDocument();
    const parts = screen.getAllByRole("link", { name: /Click to read the errors of this part$/ });
    expect(parts).toHaveLength(4);

    // The window's four hours in four equal parts: the third is 02:00 to 03:00.
    const href = parts[2]?.getAttribute("href") ?? "";
    const params = new URLSearchParams(href.slice(href.indexOf("?") + 1));
    expect(href.startsWith("/explore/logs?")).toBe(true);
    expect(params.get("q")).toBe("service:payments-gateway type:TimeoutException");
    expect(params.get("from")).toBe("2026-11-09T02:00:00.000Z");
    expect(params.get("to")).toBe("2026-11-09T03:00:00.000Z");
    expectNoDeadMarks(container);
  });

  it("IssueTrend_InARow_IsASparkThatOpensTheIssue", () => {
    const { container } = render(
      <MemoryRouter>
        <IssueTrend
          points={[0, 2, 5, 1]}
          label="TimeoutException over the range"
          lead={{ href: "/issues/42", says: "Click to open the issue" }}
        />
      </MemoryRouter>,
    );

    expect(
      screen.getByRole("link", {
        name: "TimeoutException over the range: latest 1, highest 5. Click to open the issue",
      }),
    ).toHaveAttribute("href", "/issues/42");
    expectNoDeadMarks(container);
  });
});
