import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { expectNoDeadMarks } from "../../ui/instruments";

import type * as client from "../../api/client";
import { api } from "../../api/client";
import type { MetricRange } from "../../api/types";
import { QueriesTab } from "./QueriesTab";
import { monthlyReportHash, queriesSimpleView, queriesView, tuningView } from "./testDatabase";

vi.mock("../../api/client", async (importOriginal) => {
  const original = await importOriginal<typeof client>();

  return { ...original, api: { databaseQueries: vi.fn(), databaseTuning: vi.fn() } };
});

/** Renders the tab for the SQL Server of the fixtures, over the last 6 hours unless a range is given. */
function renderTab(advanced: boolean, range: MetricRange = "6h", address = "/") {
  return render(
    <MemoryRouter initialEntries={[address]}>
      <QueriesTab engine="microsoft.sql_server" server="sql-prod-01" range={range} advanced={advanced} />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  // The server keeps the Simple view to the statements with a finding (VEY-67).
  vi.mocked(api.databaseQueries).mockImplementation((_engine, _server, _range, _system, _sort, simple) =>
    Promise.resolve(simple ? queriesSimpleView : queriesView),
  );
  // The server merges and cuts the tuning list (ADR 0044): five fixes in Simple.
  vi.mocked(api.databaseTuning).mockResolvedValue(tuningView);
});

describe("QueriesTab", () => {
  it("leads with what to do first: each fix with its script and the statements it helps (ADR 0044)", async () => {
    renderTab(false);

    const first = await screen.findByRole("region", { name: "What to do first" });
    const fixes = await within(first).findByRole("list", { name: "Fixes, the most helpful first" });
    const [index] = within(fixes).getAllByRole("listitem");
    expect(index).toHaveTextContent("Extend IX_Sales_Month on dbo.Sales");
    expect(index).toHaveTextContent("Saves at most 50% of the server's statement time");
    expect(index).toHaveTextContent("DROP_EXISTING = ON");
    expect(within(fixes).getByRole("link", { name: "Monthly sales by region ›" })).toHaveAttribute(
      "href",
      `/databases/microsoft.sql_server/sql-prod-01/queries/${monthlyReportHash}?range=6h`,
    );
    expect(api.databaseTuning).toHaveBeenCalledWith(
      "microsoft.sql_server",
      "sql-prod-01",
      "6h",
      true,
      expect.anything(),
    );
  });

  it("asks the server for the longer tuning list in the Advanced view", async () => {
    renderTab(true);

    await screen.findByRole("region", { name: "What to do first" });
    expect(api.databaseTuning).toHaveBeenCalledWith(
      "microsoft.sql_server",
      "sql-prod-01",
      "6h",
      false,
      expect.anything(),
    );
  });

  it("says when nothing needs a fix", async () => {
    vi.mocked(api.databaseTuning).mockResolvedValue({ ...tuningView, items: [] });
    renderTab(false);

    expect(await screen.findByText(/Nothing to fix in the 30 busiest statements/)).toBeVisible();
  });

  it("asks the server for the statements with a finding in the Simple view and lists its answer", async () => {
    renderTab(false);

    const worth = await screen.findByRole("region", { name: "Queries worth a look" });
    expect(within(worth).getByText("A parameter has the wrong type")).toBeVisible();
    expect(within(worth).queryByText(/Update the status of an order/)).not.toBeInTheDocument();
    expect(within(worth).getByRole("link", { name: /How to fix it/ })).toHaveAttribute(
      "href",
      `/databases/microsoft.sql_server/sql-prod-01/queries/${monthlyReportHash}?range=6h`,
    );
  });

  it("tells a window of the person's own in words and carries it to the statement", async () => {
    const from = "2026-11-25T09:00:00.000Z";
    const to = "2026-11-26T09:00:00.000Z";
    renderTab(false, `${from}~${to}`);

    const worth = await screen.findByRole("region", { name: "Queries worth a look" });
    expect(within(worth).getByText("the most time first · from 25 Nov 09:00 to 26 Nov 09:00")).toBeVisible();
    const window = new URLSearchParams({ from, to }).toString();
    expect(within(worth).getByRole("link", { name: /How to fix it/ })).toHaveAttribute(
      "href",
      `/databases/microsoft.sql_server/sql-prod-01/queries/${monthlyReportHash}?${window}`,
    );
    expect(api.databaseQueries).toHaveBeenCalledWith(
      "microsoft.sql_server",
      "sql-prod-01",
      `${from}~${to}`,
      false,
      "totalTime",
      true,
      expect.anything(),
    );
  });

  it("names the busiest statement the server gives when none shows a problem", async () => {
    vi.mocked(api.databaseQueries).mockResolvedValue({ ...queriesSimpleView, statements: [] });
    renderTab(false);

    expect(await screen.findByRole("link", { name: queriesView.busiest?.name ?? "" })).toBeVisible();
  });

  it("offers the statement that turns Query Store on", async () => {
    renderTab(false);

    const store = await screen.findByRole("region", { name: "Query Store is off" });
    expect(within(store).getByText("reporting")).toBeVisible();
    expect(within(store).getByRole("button", { name: "Copy the statement" })).toBeVisible();
  });

  it("asks the server to rank by the heading chosen, and lists the statements in its order", async () => {
    // The server ranks before it keeps the top 100, so a statement outside the slowest still shows (VEY-66).
    vi.mocked(api.databaseQueries).mockImplementation((_engine, _server, _range, _system, sort) =>
      Promise.resolve(
        sort === "runs" ? { ...queriesView, statements: [...queriesView.statements].reverse() } : queriesView,
      ),
    );
    const user = userEvent.setup();
    renderTab(true);

    const table = await screen.findByRole("table", { name: "Statements" });
    const names = () =>
      within(table)
        .getAllByRole("row")
        .slice(1)
        .map((row) => row.textContent);
    expect(names()[0]).toContain("Monthly sales by region");
    expect(within(table).getByRole("columnheader", { name: /Total/ })).toHaveAttribute("aria-sort", "descending");

    await user.click(within(table).getByRole("link", { name: "Runs" }));

    expect(api.databaseQueries).toHaveBeenLastCalledWith(
      "microsoft.sql_server",
      "sql-prod-01",
      "6h",
      false,
      "runs",
      false,
      expect.any(AbortSignal),
    );
    await waitFor(() => expect(names()[0]).toContain("Update the status of an order"));
    expect(within(table).getByRole("columnheader", { name: /Runs/ })).toHaveAttribute("aria-sort", "descending");
    expect(screen.getByText(/Not ranked: .* 6 statements/)).toBeVisible();
  });

  it("reads the order from the address, so Back and a shared link rank alike", async () => {
    renderTab(true, "6h", "/?sort=reads.desc");

    await screen.findByRole("table", { name: "Statements" });

    expect(api.databaseQueries).toHaveBeenLastCalledWith(
      "microsoft.sql_server",
      "sql-prod-01",
      "6h",
      false,
      "reads",
      false,
      expect.any(AbortSignal),
    );
  });

  it("leads from each statement's row to its page, with no dead mark", async () => {
    const { container } = renderTab(true);

    const table = await screen.findByRole("table", { name: "Statements" });

    expect(within(table).getByRole("link", { name: "Monthly sales by region" })).toHaveAttribute(
      "href",
      `/databases/microsoft.sql_server/sql-prod-01/queries/${monthlyReportHash}?range=6h`,
    );
    expectNoDeadMarks(container);
  });

  it("ranks the Simple view's statements by the time they took unless another order is asked", async () => {
    renderTab(false);

    const worth = await screen.findByRole("region", { name: "Queries worth a look" });

    expect(within(worth).getByText(/^the most time first · /)).toBeVisible();
    expect(api.databaseQueries).toHaveBeenLastCalledWith(
      "microsoft.sql_server",
      "sql-prod-01",
      "6h",
      false,
      "totalTime",
      true,
      expect.any(AbortSignal),
    );
  });

  it("asks the server for the order a figure leads with in the Simple view and names it", async () => {
    // The waits' figures lead here with sort=reads.desc: the statements that read the most first, in Simple too.
    renderTab(false, "6h", "/?sort=reads.desc");

    const worth = await screen.findByRole("region", { name: "Queries worth a look" });

    expect(within(worth).getByText(/^the most reads first · /)).toBeVisible();
    expect(api.databaseQueries).toHaveBeenLastCalledWith(
      "microsoft.sql_server",
      "sql-prod-01",
      "6h",
      false,
      "reads",
      true,
      expect.any(AbortSignal),
    );
  });
});
