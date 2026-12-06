import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as client from "../../api/client";
import { api } from "../../api/client";
import { expectNoDeadMarks } from "../../ui/instruments";
import { IndexesSection } from "./IndexesSection";
import { indexesView } from "./testDatabase";

vi.mock("../../api/client", async (importOriginal) => {
  const original = await importOriginal<typeof client>();

  return { ...original, api: { databaseIndexes: vi.fn() } };
});

/** Renders the advice of the fixtures' SQL Server on its Databases tab. */
function renderSection(advanced: boolean) {
  return render(
    <MemoryRouter initialEntries={["/databases/microsoft.sql_server/sql-prod-01?tab=databases&range=7d"]}>
      <IndexesSection engine="microsoft.sql_server" server="sql-prod-01" advanced={advanced} />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.mocked(api.databaseIndexes).mockResolvedValue(indexesView);
});

describe("IndexesSection", () => {
  it("IndexesSection_Simple_KeepsEachFindingsStatementWithoutTheList", async () => {
    renderSection(false);

    const panel = await screen.findByRole("region", { name: "Indexes and statistics" });
    expect(within(panel).getByRole("button", { name: "Copy the statement" })).toBeVisible();
    expect(within(panel).queryByRole("table")).not.toBeInTheDocument();
    expect(api.databaseIndexes).toHaveBeenLastCalledWith(
      "microsoft.sql_server",
      "sql-prod-01",
      false,
      true,
      expect.anything(),
    );
  });

  it("IndexesSection_Advanced_LeadsAnIndexToItsDatabasesDetails", async () => {
    const { container } = renderSection(true);

    const table = await screen.findByRole("table", { name: "Indexes" });
    const index = within(table).getByRole("link", { name: /IX_Orders_Status/ });
    expect(index).toHaveAttribute(
      "href",
      "/databases/microsoft.sql_server/sql-prod-01?tab=databases&range=7d#database-detail-shop",
    );
    expect(within(table).getByRole("row", { name: /IX_Orders_Status/ })).toHaveTextContent("52 k");
    expectNoDeadMarks(container);
  });
});
