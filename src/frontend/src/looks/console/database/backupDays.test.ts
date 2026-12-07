import { describe, expect, it } from "vitest";

import type { ServerBackups } from "../../../api/types";
import { serverBackups } from "../../../metrics/database/testServerOverview";
import { backupGridDays, dayRange, isDay } from "./backupDays";

/** The fixture's backups with every database on time. */
const onTime: ServerBackups = {
  ...serverBackups,
  freshness: serverBackups.freshness.map((one) => ({ ...one, state: "ok" as const })),
};

describe("the days of the backup grid", () => {
  it("backupGridDays_DayInTheRange_CountsEveryBackupAndNamesTheNewest", () => {
    const days = backupGridDays(onTime);
    const today = days.at(-1);

    expect(days).toHaveLength(7);
    // 12 full, 0 differential, and 96 log backups on the fixture's last day; its newest finished at 13:59 UTC.
    expect(today).toEqual({ date: "2026-11-26", state: "ok", count: 108, words: "108 backups, newest 13:59" });
  });

  it("backupGridDays_DatabaseOverdue_MarksTodayRedAndNamesIt", () => {
    const today = backupGridDays(serverBackups).at(-1);

    expect(today?.state).toBe("critical");
    expect(today?.words).toBe("108 backups, newest 13:59 · ReportingDB late");
  });

  it("backupGridDays_DatabaseDue_MarksTodayAmber", () => {
    const due: ServerBackups = {
      ...serverBackups,
      freshness: serverBackups.freshness.map((one) => (one.state === "critical" ? { ...one, state: "warning" } : one)),
    };

    expect(backupGridDays(due).at(-1)?.state).toBe("warning");
  });

  it("backupGridDays_PastDayWithoutBackups_IsAmber", () => {
    const quiet: ServerBackups = {
      ...onTime,
      days: [],
      grid: {
        ...onTime.grid,
        databases: onTime.grid.databases.map((row) => ({
          ...row,
          cells: row.cells.map(() => ({ full: false, differential: false, log: 0 })),
        })),
      },
    };
    const days = backupGridDays(quiet);

    expect(days[0]).toEqual({ date: onTime.grid.days[0], state: "warning", count: 0, words: "No backups" });
    expect(days.at(-1)).toMatchObject({ state: "none", words: "No backups yet" });
  });

  it("backupGridDays_DayBeforeTheRange_CountsTheGridsCells", () => {
    // Without the read's days, the first day counts SalesDB's full and 96 logs, and ReportingDB's full and 96 logs.
    const days = backupGridDays({ ...onTime, days: [] });

    expect(days[0]).toMatchObject({ state: "ok", count: 194, words: "194 backups" });
  });

  it("backupGridDays_NoDatabases_IsGrey", () => {
    const empty: ServerBackups = { ...onTime, days: [], backups: [], grid: { ...onTime.grid, databases: [] } };

    expect(backupGridDays(empty).every((day) => day.state === "none")).toBe(true);
  });

  it("dayRange_Day_IsItsWholeUtcDay", () => {
    expect(dayRange("2026-11-30")).toBe("2026-11-30T00:00:00.000Z~2026-12-01T00:00:00.000Z");
  });

  it("isDay_EditedValue_ReadsAsNone", () => {
    expect(isDay("2026-11-30")).toBe(true);
    expect(isDay("2026-13-45")).toBe(false);
    expect(isDay("yesterday")).toBe(false);
    expect(isDay(null)).toBe(false);
  });
});
