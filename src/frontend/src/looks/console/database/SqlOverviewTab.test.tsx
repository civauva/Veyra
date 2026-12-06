import { fireEvent, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { serverBackups, serverOverview } from "../../../metrics/database/testServerOverview";
import { expectNoDeadMarks } from "../../../ui/instruments";
import { SqlOverviewTab } from "./SqlOverviewTab";
import { renderArea, testServerPath } from "./testRender";

/** Renders the Now area with the fixtures. */
function renderNow() {
  return renderArea(<SqlOverviewTab overview={serverOverview} backups={serverBackups} alerts={[]} />);
}

describe("SqlOverviewTab", () => {
  it("SqlOverviewTab_Fixtures_LeadsFromEveryMark", () => {
    const { container } = renderNow();

    expectNoDeadMarks(container);
  });

  it("SqlOverviewTab_WaitType_OpensWaitsWithTheTypePickedOverTheWindow", () => {
    renderNow();

    const waits = screen.getByRole("region", { name: /^Waitss*– Where the time goes/ });
    const lock = within(waits).getByRole("link", { name: /^LCK_M_X: / });
    const cells = new URLSearchParams(lock.getAttribute("href")?.split("?")[1]).get("cells");

    expect(lock.getAttribute("href")).toMatch(`${testServerPath}/waits?`);
    expect(cells).toBe(`${serverOverview.from}~${serverOverview.to}~LCK_M_X`);
    expect(lock.getAttribute("href")).toContain("range=7d");
    // "Other" is every smaller wait together, so it opens the area as it is.
    expect(within(waits).getByRole("link", { name: /^Other: / })).toHaveAttribute(
      "href",
      `${testServerPath}/waits?range=7d`,
    );
    expect(within(waits).getByRole("link", { name: "Waits →" })).toHaveAttribute(
      "href",
      `${testServerPath}/waits?range=7d`,
    );
  });

  it("SqlOverviewTab_BackupDay_ListsThatDaysBackups", () => {
    renderNow();

    const backups = screen.getByRole("region", { name: /^Backupss*– History/ });
    const today = within(backups).getByRole("link", { name: /^2026-11-26: 108 backups, newest 13:59/ });

    expect(today).toHaveAttribute("href", `${testServerPath}/backups?day=2026-11-26&range=7d`);
    expect(within(backups).getAllByRole("link", { name: /^2026-11-\d\d: / })).toHaveLength(7);
  });

  it("SqlOverviewTab_Database_OpensItsDetailsInStorage", () => {
    renderNow();

    const inventory = screen.getByRole("region", { name: "Database inventory" });
    const largest = screen.getByRole("region", { name: /^Storages*– Size/ });

    expect(within(inventory).getByRole("link", { name: /SalesDB/ })).toHaveAttribute(
      "href",
      `${testServerPath}/storage?range=7d#database-detail-SalesDB`,
    );
    expect(within(largest).getByRole("link", { name: /^OrderDB: / })).toHaveAttribute(
      "href",
      `${testServerPath}/storage?range=7d#database-detail-OrderDB`,
    );
  });

  it("SqlOverviewTab_HeadBlocker_OpensItsTreeInBlocking", () => {
    renderNow();

    const blocking = screen.getByRole("region", { name: /^Blockings*– Sessions/ });

    expect(within(blocking).getByRole("link", { name: "64" })).toHaveAttribute(
      "href",
      `${testServerPath}/blocking?chain=64&range=7d`,
    );
  });

  it("SqlOverviewTab_FiguresAndCoverage_LeadToTheirAreas", () => {
    renderNow();

    const figures = screen.getByRole("region", { name: "Figures" });

    expect(within(figures).getByRole("link", { name: "SQL memory" })).toHaveAttribute(
      "href",
      `${testServerPath}/server?range=7d`,
    );
    expect(within(figures).getByRole("link", { name: "Last full backup" })).toHaveAttribute(
      "href",
      `${testServerPath}/backups?range=7d`,
    );
    expect(screen.getByRole("link", { name: /Jobss*sends nothing/ })).toHaveAttribute(
      "href",
      `${testServerPath}/jobs?range=7d`,
    );
    expect(screen.getByRole("link", { name: /Wait time per second/ })).toHaveAttribute(
      "href",
      `${testServerPath}/waits?range=7d`,
    );
  });

  it("SqlOverviewTab_PerformanceMoment_OpensLiveAtThatMoment", () => {
    renderNow();

    const chart = screen.getByRole("application", { name: /^CPU and memory/ });

    fireEvent.keyDown(chart, { key: "End" });
    fireEvent.keyDown(chart, { key: "Enter" });

    const last = serverOverview.performance.starts.at(-1) ?? "";

    expect(screen.getByRole("status", { name: "Address" })).toHaveTextContent(
      `${testServerPath}/live?at=${encodeURIComponent(last)}&range=7d`,
    );
  });
});
