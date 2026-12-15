import { fireEvent, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { serverBackups, serverOverview } from "../../../metrics/database/testServerOverview";
import { inSimple } from "../../../test/simpleView";
import { expectNoDeadMarks } from "../../../ui/instruments";
import { SqlOverviewTab } from "./SqlOverviewTab";
import { renderArea, testServerPath } from "./testRender";

/** Renders the Now area with the fixtures. */
function renderNow() {
  return renderArea(
    <SqlOverviewTab
      overview={serverOverview}
      backups={serverBackups}
      alerts={[]}
      issues={{ alerts: [], events: [] }}
    />,
  );
}

describe("SqlOverviewTab", () => {
  it("SqlOverviewTab_Performance_SaysCpuMemoryAndWaitsInShortAndEachOpensItsArea", () => {
    renderNow();

    const short = screen.getByRole("list", { name: "Performance in short" });
    const cpu = within(short).getByRole("link", { name: /^CPU/ });
    const memory = within(short).getByRole("link", { name: /^Memory/ });
    const waits = within(short).getByRole("link", { name: /^Waits/ });

    expect(cpu).toHaveTextContent(/average \d+% · peak \d+%/);
    expect(memory).toHaveTextContent("36 GB · 57% of 64 GB");
    expect(waits).toHaveTextContent(/\d+ ms\/s · mostly LCK_M_X/);
    expect(cpu).toHaveAttribute("href", `${testServerPath}/queries?range=7d`);
    expect(memory).toHaveAttribute("href", `${testServerPath}/server?range=7d`);
    expect(waits).toHaveAttribute("href", `${testServerPath}/waits?range=7d`);
  });

  it("SqlOverviewTab_Simple_ShowsFourFiguresAndThePerformanceChartOnly", () => {
    const { container } = renderArea(
      <div data-view="simple">
        <SqlOverviewTab overview={serverOverview} backups={serverBackups} alerts={[]} issues={null} />
      </div>,
    );
    const simple = inSimple(container);

    expect(simple.figures.map((one) => one.textContent)).toEqual([
      expect.stringContaining("Instance CPU"),
      expect.stringContaining("Blocked sessions"),
      expect.stringContaining("Last full backup"),
      expect.stringMatching(/Volume .* free/),
    ]);
    expect(simple.charts).toHaveLength(1);
    expect(simple.charts[0]?.closest("#sq-performance, .sq-performance")).not.toBeNull();
    // Three more figures in words are Advanced; Simple's one chart says the same over the range.
    expect(screen.getByRole("list", { name: "Performance in short" })).toHaveClass("advanced-only");
  });

  it("SqlOverviewTab_PerformanceOfAQuietServer_ScalesToItsValuesNotToAHundredPercent", () => {
    const quiet = {
      ...serverOverview,
      performance: {
        ...serverOverview.performance,
        cpu: serverOverview.performance.cpu.map((_, index) => 0.02 + (index % 4) * 0.02),
        sqlMemoryRatio: serverOverview.performance.cpu.map(() => 0.12),
      },
    };

    renderArea(<SqlOverviewTab overview={quiet} backups={serverBackups} alerts={[]} />);

    const chart =
      screen.getByRole("application", { name: /^CPU, memory, and waits/ }).closest("figure") ?? document.body;

    expect(within(chart as HTMLElement).queryByText("100%")).toBeNull();
    expect(within(chart as HTMLElement).getByText("20%")).toBeInTheDocument();
  });

  it("SqlOverviewTab_PerformanceChart_ReadsCpuMemoryAndWaitsEachInItsUnit", () => {
    renderNow();

    const chart = screen.getByRole("application", { name: /^CPU, memory, and waits/ });
    fireEvent.focus(chart);
    fireEvent.keyDown(chart, { key: "Home" });

    const tip = screen.getAllByRole("status").find((one) => /Waits/.test(one.textContent ?? ""));
    expect(tip?.textContent).toMatch(/CPU \(instance\)\d+%/);
    expect(tip?.textContent).toMatch(/Waits\d+ ms\/s/);
  });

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

  it("SqlOverviewTab_Cards_ReadWithoutGluedOrCutWords", () => {
    renderNow();

    // Wait types keep their whole names, in mono; the week of backups sits in one row (VEY-241).
    const waits = screen.getByRole("region", { name: /^Waitss*– Where the time goes/ });
    expect(waits.querySelector(".ins-ranked")).toHaveClass("ins-ranked-mono");
    const backups = screen.getByRole("region", { name: /^Backupss*– History/ });
    expect(backups.querySelector(".ins-day-list")).toHaveClass("ins-day-list-week");

    // A counter's name and value on one line, the change under the value.
    const counter = document.querySelector(".sq-counters > div") as HTMLElement;
    const value = counter.querySelector("dd") as HTMLElement;
    expect(value.querySelector(".sq-counter-value")).not.toBeNull();
    expect(value.lastElementChild).toHaveClass("sq-change");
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
  });

  it("SqlOverviewTab_PerformanceMoment_PicksItsHourAndOpensItsSessionsStatementsAndWaits", () => {
    renderNow();

    const chart = screen.getByRole("application", { name: /^CPU, memory, and waits/ });

    fireEvent.keyDown(chart, { key: "End" });
    fireEvent.keyDown(chart, { key: "Enter" });

    const last = serverOverview.performance.starts.at(-1) ?? "";
    const panel = screen.getByRole("region", { name: "The window picked" });
    const address = decodeURIComponent(screen.getByRole("status", { name: "Address" }).textContent ?? "");

    expect(address).toContain(`when=${last}`);
    expect(within(panel).getByRole("link", { name: /^Sessions at / })).toHaveAttribute(
      "href",
      `${testServerPath}/live?at=${encodeURIComponent(last)}&range=7d`,
    );
    expect(within(panel).getByRole("link", { name: "Statements" }).getAttribute("href")).toMatch(
      new RegExp(`^${testServerPath}/queries\\?from=`),
    );
    expect(within(panel).getByRole("link", { name: "Waits" }).getAttribute("href")).toContain(
      `${testServerPath}/waits?`,
    );
    expect(
      within(panel).getByText("No alerts opened and the server reported nothing that needs you in this window."),
    ).toBeVisible();
  });

  it("SqlOverviewTab_PerformanceZoom_NarrowsTheChartInTheAddressAndTheChipTakesItOut", () => {
    renderNow();

    const chart = screen.getByRole("application", { name: /^CPU, memory, and waits/ });
    const firstHour = () => {
      fireEvent.keyDown(chart, { key: "Home" });

      return screen.getByRole("status", { name: "" }).textContent ?? "";
    };
    fireEvent.focus(chart);
    const before = firstHour();

    // Zoomed in around the latest hour, the chart no longer starts where the range does.
    fireEvent.keyDown(chart, { key: "End" });
    fireEvent.keyDown(chart, { key: "+" });

    const address = () => decodeURIComponent(screen.getByRole("status", { name: "Address" }).textContent ?? "");
    expect(address()).toMatch(/zoom=[^&]+~/);
    // The chart now starts later: it shows only the window zoomed into.
    expect(firstHour()).not.toBe(before);

    fireEvent.click(screen.getByRole("button", { name: /^Clear the pick Zoomed: / }));
    expect(address()).not.toContain("zoom=");
  });

  it("SqlOverviewTab_IssueMark_PicksItsHourAndListsWhatWentWrongThen", () => {
    const at = serverOverview.performance.starts[3] as string;

    renderArea(
      <SqlOverviewTab
        overview={serverOverview}
        backups={serverBackups}
        alerts={[]}
        issues={{
          alerts: [],
          events: [
            {
              at,
              name: "Deadlock",
              severity: "warning",
              words: "",
              error: 1205,
              errorSeverity: 13,
              wait: "",
              message: "",
            },
          ],
        }}
      />,
    );

    // Issues are one lane of dots above the chart, never labels over one another (VEY-236).
    const lane = screen.getByRole("list", { name: "Issues" });
    fireEvent.click(within(lane).getByRole("button", { name: /^Deadlock at / }));

    const panel = screen.getByRole("region", { name: "The window picked" });
    const deadlock = within(panel).getByRole("link", { name: /Deadlock/ });

    expect(deadlock.getAttribute("href")).toMatch(new RegExp(`^${testServerPath}/events\\?from=`));
  });
});
