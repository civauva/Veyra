import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type * as client from "../../api/client";
import { api } from "../../api/client";
import type { DatabaseQuery } from "../../api/types";
import { inSimple } from "../../test/simpleView";
import { expectNoDeadMarks } from "../../ui/instruments";
import { QueryScreen } from "./QueryScreen";
import { monthlyReportHash, queryView } from "./testDatabase";

vi.mock("../../api/client", async (importOriginal) => {
  const original = await importOriginal<typeof client>();

  return { ...original, api: { databaseQuery: vi.fn() } };
});

/** The monthly report with a second, older plan that seeks rather than scans. */
const twoPlans: DatabaseQuery = {
  ...queryView,
  plans: [
    ...queryView.plans,
    {
      hash: "0xB2",
      runs: 30,
      perRunSeconds: 0.4,
      cpuPerRunSeconds: 0.2,
      readsPerRun: 1_200,
      firstSeen: "2026-11-01T08:00:00Z",
      lastSeen: "2026-11-09T08:00:00Z",
      captured: true,
      operators: [
        {
          depth: 0,
          physical: "Nested Loops",
          logical: "Inner Join",
          target: null,
          costShare: 0.1,
          estimatedRows: 40,
          warned: false,
        },
        {
          depth: 1,
          physical: "Index Seek",
          logical: "Index Seek",
          target: "dbo.Orders.IX_Customer",
          costShare: 0.9,
          estimatedRows: 40,
          warned: false,
        },
      ],
      warnings: [],
    },
  ],
};

/** Shows the address, so a test can see what a link put into it. */
function Address() {
  const location = useLocation();

  return <output aria-label="Address">{location.search}</output>;
}

/** Renders the statement's page at an address under its server. */
function renderPage(search = "?range=24h") {
  return render(
    <MemoryRouter
      initialEntries={[`/databases/microsoft.sql_server/sql-prod-01/queries/${monthlyReportHash}${search}`]}
    >
      <Routes>
        <Route
          path="/databases/:engine/:server/queries/:hash"
          element={
            <>
              <QueryScreen />
              <Address />
            </>
          }
        />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.mocked(api.databaseQuery).mockResolvedValue(twoPlans);
});

afterEach(() => {
  localStorage.removeItem("veyra.view");
});

describe("QueryScreen", () => {
  it("draws the time per run on the shared time chart, with no dead mark, in the Simple view", async () => {
    const { container } = renderPage();

    expect(await screen.findByRole("heading", { level: 1, name: "Monthly sales by region" })).toBeVisible();
    expect(container.querySelector("[data-instrument]")).not.toBeNull();
    expect(screen.queryByRole("table", { name: /Operators/ })).not.toBeInTheDocument();
    expectNoDeadMarks(container);
  });

  it("leaves the Query Store history to Advanced, so Simple draws one chart", async () => {
    const interval = {
      plan: "0xA1",
      runs: 4,
      perRunSeconds: 1.2,
      cpuPerRunSeconds: 0.8,
      readsPerRun: 9_000,
      topWait: "Buffer IO",
      waitSeconds: 2,
    };
    vi.mocked(api.databaseQuery).mockResolvedValue({
      ...twoPlans,
      history: [
        { ...interval, start: "2026-11-09T08:00:00Z", end: "2026-11-09T08:15:00Z" },
        { ...interval, start: "2026-11-09T08:15:00Z", end: "2026-11-09T08:30:00Z" },
      ],
    });
    const { container } = renderPage();

    await screen.findByRole("heading", { level: 1, name: "Monthly sales by region" });
    const shown = inSimple(container);

    expect(shown.figures.length).toBeLessThanOrEqual(4);
    expect(shown.charts).toHaveLength(1);
    expect(screen.getByRole("heading", { name: "History from Query Store" }).closest(".advanced-only")).not.toBeNull();
  });

  it("opens the plan the address names, so a link and Back open the same plan", async () => {
    localStorage.setItem("veyra.view", "advanced");
    const { container } = renderPage("?range=24h&plan=0xB2");

    const plans = await screen.findByRole("region", { name: "Plans" });
    const chosen = within(plans).getByRole("link", { name: /^0xB2/ });
    expect(chosen).toHaveAttribute("aria-current", "true");
    const operators = within(plans).getByRole("table", { name: "Operators in plan order" });
    expect(operators).toHaveTextContent("Index Seek");
    expect(operators).not.toHaveTextContent("Clustered Index Scan");
    expectNoDeadMarks(container);
  });

  it("puts the plan chosen into the address", async () => {
    localStorage.setItem("veyra.view", "advanced");
    const user = userEvent.setup();
    renderPage("?range=24h&plan=0xB2");

    const plans = await screen.findByRole("region", { name: "Plans" });
    const other = within(plans).getByRole("link", { name: /^0xA1/ });
    expect(other).toHaveAttribute(
      "href",
      `/databases/microsoft.sql_server/sql-prod-01/queries/${monthlyReportHash}?plan=0xA1&range=24h`,
    );

    await user.click(other);

    expect(screen.getByRole("status", { name: "Address" })).toHaveTextContent("?plan=0xA1&range=24h");
    expect(within(plans).getByRole("table", { name: "Operators in plan order" })).toHaveTextContent(
      "Clustered Index Scan",
    );
  });

  it("opens the newest plan when the address names none or one it does not know", async () => {
    localStorage.setItem("veyra.view", "advanced");
    renderPage("?range=24h&plan=0xFF");

    const plans = await screen.findByRole("region", { name: "Plans" });
    expect(within(plans).getByRole("link", { name: /^0xA1/ })).toHaveAttribute("aria-current", "true");
  });
});
