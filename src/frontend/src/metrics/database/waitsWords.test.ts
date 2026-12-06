import { describe, expect, it } from "vitest";

import type { WaitRow } from "../../api/client";
import {
  categoryLead,
  categoryShares,
  categoryWords,
  pickTypes,
  timesUsual,
  waitSort,
  waitsSortKey,
  waitSteps,
  waitTableSort,
  waitsSentence,
  windowBefore,
} from "./waitsWords";

/** A row of the waits read. */
function row(key: string, category: string, seconds: number, types: string[] = [key]): WaitRow {
  return { key, category, simple: "", types, seconds, averageSeconds: null, cells: [], system: false };
}

describe("waitsWords", () => {
  it("waitSort_DescendingHeading_IsTheReadsMinusName", () => {
    expect(waitSort({ key: "waited", direction: "desc" })).toBe("-waited");
    expect(waitSort({ key: "runs", direction: "asc" })).toBe("runs");
    expect(waitSort({ key: "plans", direction: "desc" })).toBe("-plans");
    expect(waitSort(null)).toBe("-waited");
  });

  it("waitSort_AnotherTablesKey_IsTheMostWaited", () => {
    // Queries' order, carried over by a tab, or an edited address: the server would refuse them.
    expect(waitSort({ key: "reads", direction: "desc" })).toBe("-waited");
    expect(waitSort({ key: "statement", direction: "desc" })).toBe("-waited");
    expect(waitTableSort({ key: "reads", direction: "desc" })).toEqual({ key: "waited", direction: "desc" });
    expect(waitTableSort({ key: "longest", direction: "asc" })).toEqual({ key: "longest", direction: "asc" });
  });

  it("waitsSortKey_IsItsOwn_NotQueriesSort", () => {
    expect(waitsSortKey).not.toBe("sort");
  });

  it("windowBefore_PresetAndWindow_IsAsLongAndEndsWhereTheRangeStarts", () => {
    const now = Date.parse("2026-11-10T12:00:00.000Z");

    expect(windowBefore("24h", now)).toBe("2026-11-08T12:00:00.000Z~2026-11-09T12:00:00.000Z");
    expect(windowBefore("2026-11-01T06:00:00.000Z~2026-11-01T12:00:00.000Z", now)).toBe(
      "2026-11-01T00:00:00.000Z~2026-11-01T06:00:00.000Z",
    );
  });

  it("waitSteps_AWeek_AsksForAnHourAStepWhenThePixelsAllow", () => {
    expect(waitSteps("7d", 180)).toBe(168);
    expect(waitSteps("7d", 90)).toBe(90);
    expect(waitSteps("24h", 180)).toBe(24);
    expect(waitSteps("1h", 180)).toBe(12);
  });

  it("categoryShares_TypesOfOneCategory_AddUpWithTheirUsual", () => {
    const shares = categoryShares(
      [row("LCK_M_U", "Lock", 60), row("LCK_M_X", "Lock", 20), row("PAGEIOLATCH_SH", "Disk I/O", 20)],
      [row("LCK_M_U", "Lock", 10), row("PAGEIOLATCH_SH", "Disk I/O", 90)],
    );

    expect(shares).toEqual([
      { category: "Lock", seconds: 80, share: 0.8, usualSeconds: 10, usualShare: 0.1 },
      { category: "Disk I/O", seconds: 20, share: 0.2, usualSeconds: 90, usualShare: 0.9 },
    ]);
  });

  it("categoryShares_WithoutTheWindowBefore_HasNoUsual", () => {
    expect(categoryShares([row("CXPACKET", "Parallelism", 5)], null)[0]).toMatchObject({
      share: 1,
      usualSeconds: null,
      usualShare: null,
    });
  });

  it("timesUsual_OnlyClearlyAbove_SaysHowManyTimes", () => {
    expect(timesUsual(0.38, 0.09)).toBe(4);
    expect(timesUsual(0.3, 0.2)).toBe(1.5);
    expect(timesUsual(0.25, 0.2)).toBeNull();
    expect(timesUsual(0.25, null)).toBeNull();
  });

  it("waitsSentence_TopCategoryAsUsual_SaysSoWithoutAFix", () => {
    const sentence = waitsSentence(
      "sql-01",
      "Over the last 7 days",
      categoryShares(
        [row("SOS", "CPU", 62), row("LCK_M_U", "Lock", 38)],
        [row("SOS", "CPU", 61), row("LCK_M_U", "Lock", 39)],
      ),
    );

    expect(sentence).toBe(
      "Over the last 7 days, sql-01 waited mostly for the CPU: 62% of all waiting, about as usual.",
    );
  });

  it("waitsSentence_TopCategoryAboveUsual_EndsWithItsFix", () => {
    const sentence = waitsSentence(
      "sql-01",
      "Over the last 7 days",
      categoryShares(
        [row("LCK_M_U", "Lock", 38), row("SOS", "CPU", 12)],
        [row("LCK_M_U", "Lock", 9), row("SOS", "CPU", 91)],
      ),
    );

    expect(sentence).toBe(
      "Over the last 7 days, sql-01 waited mostly for locks: 76% of all waiting, 8 times its usual 9%. " +
        categoryWords("Lock").fix,
    );
  });

  it("waitsSentence_NothingWaited_SaysSo", () => {
    expect(waitsSentence("sql-01", "Over the last hour", [])).toBe(
      "Over the last hour, sql-01 waited for nothing worth a look.",
    );
  });

  it("pickTypes_TypeRows_NameThemselves_WithoutTheMap", () => {
    expect(pickTypes(["LCK_M_U"], null, "type")).toEqual(["LCK_M_U"]);
  });

  it("pickTypes_CategoryRows_NameTheirTypes_OnceTheMapAnswers", () => {
    const rows = [row("Lock", "Lock", 10, ["LCK_M_U", "LCK_M_X"]), row("CPU", "CPU", 4, ["SOS_SCHEDULER_YIELD"])];

    expect(pickTypes(["Lock", "CPU"], rows, "category")).toEqual(["LCK_M_U", "LCK_M_X", "SOS_SCHEDULER_YIELD"]);
  });

  it("pickTypes_CategoryBeforeTheMap_OrNotOnIt_IsNull", () => {
    // A category is never sent as a wait type: the read waits for the map, and a category it lacks names nothing.
    expect(pickTypes(["Lock"], null, "category")).toBeNull();
    expect(pickTypes(["Lock"], [], "category")).toBeNull();
    expect(pickTypes(["Memory"], [row("Lock", "Lock", 10, ["LCK_M_U"])], "category")).toBeNull();
  });

  it("categoryLead_EachCategory_LeadsWhereItsCauseIs", () => {
    expect(categoryLead("Lock")).toEqual({ area: "blocking", says: "See who holds the locks on Blocking" });
    expect(categoryLead("Disk I/O")).toEqual({
      area: "queries",
      query: { sort: "reads.desc" },
      says: "See the statements that read the most",
    });
    expect(categoryLead("CPU")).toEqual({
      area: "queries",
      query: { sort: "cpu.desc" },
      says: "See the statements that use the most CPU",
    });
    expect(categoryLead("Network")).toEqual({ area: "live", says: "See the sessions waiting now on Live" });
  });
});
