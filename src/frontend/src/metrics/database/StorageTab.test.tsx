import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useLocation } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as client from "../../api/client";
import { api, ApiError } from "../../api/client";
import { expectNoDeadMarks } from "../../ui/instruments";
import { StorageTab } from "./StorageTab";
import { asServer, storageView } from "./testDatabase";

vi.mock("../../api/client", async (importOriginal) => {
  const original = await importOriginal<typeof client>();

  return { ...original, api: { databaseStorage: vi.fn() } };
});

/** The address the router is at, for a test to read after a mark opens. */
function Where() {
  const location = useLocation();

  return <p data-testid="address">{`${location.pathname}${location.search}${location.hash}`}</p>;
}

/** Renders the tab for the SQL Server of the fixtures, at an address of its Storage area. */
function renderTab(
  advanced: boolean,
  { listed = false, where = "/databases/microsoft.sql_server/sql-prod-01/storage" } = {},
) {
  return render(
    <MemoryRouter initialEntries={[where]}>
      <StorageTab engine="microsoft.sql_server" server="sql-prod-01" advanced={advanced} listed={listed} />
      <Where />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  // The server leaves its own databases out unless System is on (VEY-66).
  vi.mocked(api.databaseStorage).mockImplementation((_engine, _server, system) => {
    const databases = asServer(storageView.databases, system, (database) => database.name);

    return Promise.resolve({ ...storageView, databases: databases.rows, hiddenDatabases: databases.hidden });
  });
});

describe("StorageTab", () => {
  it("StorageTab_Simple_SaysWhatNeedsDoingAndRanksTheVolumes", async () => {
    const { container } = renderTab(false);

    const needs = await screen.findByRole("region", { name: "Needs doing" });
    expect(within(needs).getByText("shop has no full backup for 1 d 7 h")).toBeVisible();
    expect(within(needs).getByRole("button", { name: "Copy the statement" })).toBeVisible();
    // Without the list of databases on the screen, the Simple view has nowhere to lead a database.
    expect(within(needs).queryByRole("link", { name: /shop/ })).not.toBeInTheDocument();

    // D: is 85% used, the volume rule's warning, so it leads to what that means and how to fix it; L: leads nowhere.
    const volumes = screen.getByRole("region", { name: "Volumes" });
    const full = within(volumes).getByRole("link", { name: /^D:: 85%\. Click to see what it means and how to fix it/ });
    expect(full).toHaveAttribute(
      "href",
      "/alerts/rules/db-volume-space?kind=database&name=microsoft.sql_server+sql-prod-01&part=D%3A#fix",
    );
    expect(within(volumes).getByText("L:")).toBeVisible();
    expect(within(volumes).getAllByRole("link")).toHaveLength(1);
    expect(screen.queryByRole("region", { name: "Each database" })).not.toBeInTheDocument();
    expectNoDeadMarks(container);
  });

  it("StorageTab_SimpleBesideTheList_LeadsAFindingToItsDatabasesRow", async () => {
    renderTab(false, { listed: true, where: "/databases/microsoft.sql_server/sql-prod-01?tab=databases&range=7d" });

    const needs = await screen.findByRole("region", { name: "Needs doing" });
    expect(within(needs).getByRole("link", { name: "See shop in the list" })).toHaveAttribute(
      "href",
      "/databases/microsoft.sql_server/sql-prod-01?tab=databases&range=7d#database-row-shop",
    );
  });

  it("StorageTab_Advanced_ListsEachDatabaseWithItsFiles", async () => {
    const { container } = renderTab(true);

    const each = await screen.findByRole("region", { name: "Each database" });
    // shop and reporting; tempdb is the server's own and waits for System (VEY-64).
    expect(within(each).getAllByText(/last good CHECKDB 2 d ago/)).toHaveLength(2);
    expect(within(each).getByRole("note")).toHaveTextContent("1 system database hidden.");
    const files = within(each).getByRole("table", { name: "Files of shop" });
    expect(within(files).getByRole("row", { name: /shop_data/ })).toBeInTheDocument();
    expectNoDeadMarks(container);
  });

  it("StorageTab_Advanced_LeadsAFindingToItsDatabasesDetailsAndOpensThem", async () => {
    const user = userEvent.setup();
    renderTab(true);

    const needs = await screen.findByRole("region", { name: "Needs doing" });
    await screen.findByRole("region", { name: "Each database" });
    const link = within(needs).getByRole("link", { name: "See shop's details" });
    expect(link).toHaveAttribute("href", "/databases/microsoft.sql_server/sql-prod-01/storage#database-detail-shop");

    await user.click(link);

    const detail = document.getElementById("database-detail-shop") as HTMLDetailsElement;
    expect(detail.open).toBe(true);
    expect(detail).toHaveFocus();
    expect(detail).toHaveClass("pulse-once");
  });

  it("StorageTab_AddressNamesADatabase_OpensItsDetailsAndPulsesThem", async () => {
    // Console's Overview links a database to its details on the Storage area (ADR 0058).
    renderTab(true, { where: "/databases/microsoft.sql_server/sql-prod-01/storage#database-detail-reporting" });

    await screen.findByRole("region", { name: "Each database" });
    const detail = document.getElementById("database-detail-reporting") as HTMLDetailsElement;
    expect(detail.open).toBe(true);
    expect(detail).toHaveClass("pulse-once");
    expect((document.getElementById("database-detail-shop") as HTMLDetailsElement).open).toBe(false);
  });

  it("StorageTab_NoReadYet_SaysTheAgentHasNotSentOne", async () => {
    vi.mocked(api.databaseStorage).mockRejectedValue(new ApiError(404, "Not found"));
    renderTab(false);

    expect(await screen.findByText(/has not sent a storage read yet/)).toBeVisible();
  });
});
