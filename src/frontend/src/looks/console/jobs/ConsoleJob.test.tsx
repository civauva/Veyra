import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as client from "../../../api/client";
import { api } from "../../../api/client";
import { customerSyncDetails } from "../../../jobs/testJobs";
import { SignedIn } from "../../../test/signedIn";
import { inSimple } from "../../../test/simpleView";
import { expectNoDeadMarks } from "../../../ui/instruments";
import { adminAccess, sessionWith } from "../../../users/testAccess";
import { ConsoleJob } from "./ConsoleJob";

vi.mock("../../../api/client", async (importOriginal) => {
  const original = await importOriginal<typeof client>();

  return {
    ...original,
    api: {
      job: vi.fn(),
      thingSummary: vi.fn(() => Promise.reject(new Error("No summary in this test."))),
    },
  };
});

/** The address the router is at, for a test to read after a mark opens. */
function Where() {
  const location = useLocation();

  return <p data-testid="address">{`${location.pathname}${location.search}${location.hash}`}</p>;
}

function renderAt(path: string) {
  return render(
    <SignedIn session={sessionWith("Viewer", { ...adminAccess, isAdmin: false })}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/jobs/:id/:area?" element={<ConsoleJob />} />
        </Routes>
        <Where />
      </MemoryRouter>
    </SignedIn>,
  );
}

beforeEach(() => {
  localStorage.clear();
  vi.mocked(api.job).mockResolvedValue(customerSyncDetails);
});

describe("ConsoleJob", () => {
  it("ConsoleJob_Now_DrawsEveryRunAsADotThatOpensIt", async () => {
    const { container } = renderAt("/jobs/job-customersync?range=24h");

    const chart = await screen.findByRole("application", { name: /^Run durations/ });
    expect(within(chart).getByRole("img", { name: /^Durations of 96 runs/ })).toBeInTheDocument();
    expectNoDeadMarks(container);

    // The dot before the newest is the run of 14:30, which the page lists.
    fireEvent.click(chart.querySelectorAll("[data-mark=dot]")[94] as Element);
    expect(screen.getByTestId("address")).toHaveTextContent("/jobs/job-customersync/runs?run=run-94&range=24h#jb-run");
    expect(await screen.findByRole("heading", { name: /^Run .*14:30$/ })).toBeInTheDocument();
  });

  it("ConsoleJob_Simple_ShowsFourFiguresOneChartAndLeavesRunsToAdvanced", async () => {
    localStorage.setItem("veyra.view", "simple");
    const { container } = renderAt("/jobs/job-customersync?range=24h");

    await screen.findByRole("application", { name: /^Run durations/ });
    const shown = inSimple(container);
    const strip = within(container).getByRole("link", { name: /^Runs/ });

    expect(shown.figures).toHaveLength(4);
    expect(shown.charts).toHaveLength(1);
    expect(strip.closest("li")).toHaveClass("advanced-only");
  });

  it("ConsoleJob_Runs_AreATableWhoseRowsPickTheRun", async () => {
    const user = userEvent.setup();
    localStorage.setItem("veyra.view", "advanced");
    const { container } = renderAt("/jobs/job-customersync/runs?range=24h");

    const table = await screen.findByRole("table", { name: "Runs" });
    const [, newest, ...older] = within(table).getAllByRole("row");
    expect(newest).toHaveAttribute("aria-current", "true");
    expect(newest).toHaveTextContent("Npgsql.NpgsqlException");
    expectNoDeadMarks(container);

    const oldest = older.at(-1) as HTMLElement;
    await user.click(within(oldest).getByRole("link"));
    expect(screen.getByTestId("address")).toHaveTextContent("/jobs/job-customersync/runs?run=run-88&range=24h");
    // A row pick keeps the reader where they are: no anchor, so nothing scrolls or takes the focus.
    expect(screen.getByTestId("address")).not.toHaveTextContent("#jb-run");
    expect(
      within(await screen.findByRole("table", { name: "Runs" }))
        .getAllByRole("row")
        .at(-1),
    ).toHaveAttribute("aria-current", "true");
    expect(screen.getByRole("region", { name: /^Run .*13:00$/ })).toHaveTextContent("Trace expired");
  });
});
