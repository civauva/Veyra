import { act, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as client from "../../../api/client";
import { api } from "../../../api/client";
import type { ServerBackups } from "../../../api/types";
import { serverBackups } from "../../../metrics/database/testServerOverview";
import { expectNoDeadMarks } from "../../../ui/instruments";
import { SqlBackupsTab } from "./SqlBackupsTab";
import { renderArea, testServerPath } from "./testRender";

vi.mock("../../../api/client", async (importOriginal) => {
  const original = await importOriginal<typeof client>();

  return { ...original, api: { databaseBackups: vi.fn() } };
});

/** The backups of Nov 24 alone, as the server answers the read of that day. */
const ofNov24: ServerBackups = {
  ...serverBackups,
  from: "2026-11-24T00:00:00.000Z",
  to: "2026-11-25T00:00:00.000Z",
  backups: [
    {
      database: "ReportingDB",
      type: "full",
      startedAt: "2026-11-24T03:00:00.000Z",
      finishedAt: "2026-11-24T03:10:00.000Z",
      seconds: 600,
      bytes: 2 * 1024 ** 3,
      compressedBytes: null,
      copyOnly: false,
      device: null,
    },
  ],
};

/** Renders the Backups area with the fixtures, Advanced, at an address. */
function renderBackups(query = "range=7d", view: "simple" | "advanced" = "advanced") {
  localStorage.setItem("veyra.view", view);

  return renderArea(
    <SqlBackupsTab backups={serverBackups} error={null} block="microsoft.sql_server sql-prod-01" />,
    `${testServerPath}/backups?${query}`,
  );
}

beforeEach(() => {
  vi.mocked(api.databaseBackups).mockReset();
  vi.mocked(api.databaseBackups).mockResolvedValue(ofNov24);
});

describe("SqlBackupsTab", () => {
  it("SqlBackupsTab_Fixtures_LeadsFromEveryMark", () => {
    const { container } = renderBackups();

    expectNoDeadMarks(container);
    // Without a day, the history is the range's, from the screen's own read.
    expect(api.databaseBackups).not.toHaveBeenCalled();
  });

  it("SqlBackupsTab_Day_ListsThatDaysBackupsReadForThatDayAlone", async () => {
    renderBackups("range=7d&day=2026-11-24");

    const history = await screen.findByRole("region", { name: /^Backups · Nov 24/ });

    expect(await within(history).findByText(/03:10/)).toBeInTheDocument();
    expect(within(history).queryByText("SalesDB")).not.toBeInTheDocument();
    expect(api.databaseBackups).toHaveBeenCalledWith(
      "microsoft.sql_server",
      "sql-prod-01",
      "2026-11-24T00:00:00.000Z~2026-11-25T00:00:00.000Z",
      false,
      expect.anything(),
    );
  });

  it("SqlBackupsTab_DayCell_PutsTheDayInTheAddressAndTheChipClearsIt", async () => {
    renderBackups();

    const grid = screen.getByRole("region", { name: "The last 7 days" });

    act(() => {
      within(grid)
        .getByRole("link", { name: /^2026-11-24: / })
        .click();
    });

    const address = screen.getByRole("status", { name: "Address" });

    expect(address).toHaveTextContent(`${testServerPath}/backups?range=7d&day=2026-11-24`);
    expect(await screen.findByRole("region", { name: /^Backups · Nov 24/ })).toBeInTheDocument();

    act(() => {
      screen.getByRole("button", { name: "Clear the pick Nov 24" }).click();
    });

    expect(address).toHaveTextContent(`${testServerPath}/backups?range=7d`);
    expect(screen.getByRole("region", { name: "Backup history" })).toHaveTextContent("SalesDB");
  });

  it("SqlBackupsTab_LateDatabase_KeepsTheLinkToHowToFixIt", () => {
    const { container } = renderBackups();

    const freshness = screen.getByRole("region", { name: "Backup freshness" });

    expect(within(freshness).getByRole("link", { name: "Overdue" }).getAttribute("href")).toMatch(
      /^\/alerts\/rules\/db-backup-age.*#fix$/,
    );
    expect(within(freshness).getByRole("link", { name: /^ReportingDB/ })).toHaveAttribute(
      "href",
      `${testServerPath}/storage?range=7d#database-detail-ReportingDB`,
    );
    expectNoDeadMarks(container);
  });

  it("SqlBackupsTab_BackupsInTheRangeInSimple_LeadsToAPartSimpleShows", () => {
    renderBackups("range=7d", "simple");

    act(() => {
      screen.getByRole("button", { name: /^Backups in the range/ }).click();
    });

    const part = document.activeElement;
    expect(part).toHaveAttribute("id", "sq-freshness-card");
    expect(part).not.toHaveClass("advanced-only");
  });

  it("SqlBackupsTab_BackupsInTheRangeInAdvanced_LeadsToTheHistory", () => {
    renderBackups();

    act(() => {
      screen.getByRole("button", { name: /^Backups in the range/ }).click();
    });

    expect(document.activeElement).toHaveAttribute("id", "sq-history-card");
  });
});
