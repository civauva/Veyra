import { describe, expect, it } from "vitest";

import { daysOfWindow, dayWords, readQuery, summarySentence, writeQuery } from "./alertQuery";
import { historySummary } from "./testAlertHistory";

const now = Date.parse("2026-11-26T12:00:00Z");

/** A window counted back from now by so many hours. */
function hoursBack(hours: number) {
  return { from: new Date(now - hours * 3_600_000).toISOString(), to: new Date(now).toISOString() };
}

describe("the alerts period of a look whose top bar chooses the range", () => {
  it("daysOfWindow_ShorterThanADay_IsOneDay", () => {
    expect(daysOfWindow(hoursBack(0.25), now)).toBe(1);
    expect(daysOfWindow(hoursBack(24), now)).toBe(1);
  });

  it("daysOfWindow_WholeDays_AreThoseDays", () => {
    expect(daysOfWindow(hoursBack(7 * 24), now)).toBe(7);
    expect(daysOfWindow(hoursBack(30 * 24), now)).toBe(30);
  });

  it("daysOfWindow_ReadAMomentAfterTheWindowWasTaken_KeepsItsWholeDays", () => {
    // The window is worked out first and the days a moment later, on a busy machine seconds later.
    expect(daysOfWindow(hoursBack(7 * 24), now + 5_000)).toBe(7);
  });

  it("daysOfWindow_LongerThanTheHistoryKept_IsTheHistoryKept", () => {
    expect(daysOfWindow(hoursBack(200 * 24), now)).toBe(90);
  });

  it("daysOfWindow_InvalidStart_IsThirtyDays", () => {
    expect(daysOfWindow({ from: "never", to: new Date(now).toISOString() }, now)).toBe(30);
  });

  it("summarySentence_OneDay_SaysTheLastDay", () => {
    expect(summarySentence({ ...historySummary, total: 0 }, 1)).toContain("No alerts in the last day.");
  });
});

describe("the day picked on the alerts per day (ADR 0058)", () => {
  it("readQuery_Day_IsKeptAsADate", () => {
    expect(readQuery(new URLSearchParams("day=2026-11-10")).day).toBe("2026-11-10");
  });

  it("readQuery_DayNotADate_IsNone", () => {
    expect(readQuery(new URLSearchParams("day=yesterday")).day).toBeUndefined();
    expect(readQuery(new URLSearchParams("day=2026-13-40")).day).toBeUndefined();
  });

  it("writeQuery_Day_IsWrittenAndLeftOutWithoutOne", () => {
    const query = readQuery(new URLSearchParams());

    expect(writeQuery({ ...query, day: "2026-11-10" }).get("day")).toBe("2026-11-10");
    expect(writeQuery(query).has("day")).toBe(false);
  });

  it("dayWords_Day_SaysTheDayAndHowManyOpenedThatDay", () => {
    // The count is of every alert that opened that day, whatever else the list is narrowed to.
    expect(dayWords("2026-11-10", 3)).toBe("Tue, Nov 10 · 3 opened that day");
    expect(dayWords("2026-11-10", 1)).toBe("Tue, Nov 10 · 1 opened that day");
    expect(dayWords("2026-11-10", null)).toBe("Tue, Nov 10");
  });
});
