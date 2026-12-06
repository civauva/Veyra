import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { setDisplayZone } from "../time/zone";
import { tracesPage } from "./testTraces";
import {
  boxWords,
  clockSeconds,
  dayAndClock,
  durationChoices,
  failedShare,
  orderChoices,
  orderWords,
  showChoices,
  traceChange,
  traceStatus,
} from "./traceWords";

beforeEach(() => setDisplayZone("UTC"));

afterEach(() => setDisplayZone("UTC"));

const summary = { traces: 106, previousTraces: 100, failed: 3, slow: 9, p50Ms: 62, p95Ms: 214, services: 9 };

describe("traceChange", () => {
  it("traceChange_EarlierPeriod_IsTheShareOfChange", () => {
    expect(traceChange(summary)).toBeCloseTo(0.06, 5);
  });

  it("traceChange_NothingBefore_IsNull", () => {
    expect(traceChange({ ...summary, previousTraces: null })).toBeNull();
    expect(traceChange({ ...summary, previousTraces: 0 })).toBeNull();
  });
});

describe("failedShare", () => {
  it("failedShare_FewOfMany_KeepsTwoDecimals", () => {
    expect(failedShare(3, 18_402)).toBe("0.02%");
    expect(failedShare(8, 96)).toBe("8.33%");
    expect(failedShare(0, 2550)).toBe("0.00%");
  });

  it("failedShare_NoTraces_IsADash", () => {
    expect(failedShare(0, 0)).toBe("—");
  });
});

describe("traceStatus", () => {
  it("traceStatus_EachTrace_IsFailedSlowOrOk", () => {
    const [failed, ok] = tracesPage.items;

    if (!failed || !ok) {
      throw new Error("The fixture lists two traces.");
    }

    expect(traceStatus(failed, 900)).toBe("failed");
    expect(traceStatus({ ...ok, durationMs: 950 }, 900)).toBe("slow");
    expect(traceStatus(ok, 900)).toBe("ok");
    expect(traceStatus(ok, null)).toBe("ok");
  });
});

describe("clockSeconds", () => {
  it("clockSeconds_Instant_IsTheTimeOfDayWithSeconds", () => {
    expect(clockSeconds("2026-11-09T14:32:08.421Z")).toBe("14:32:08");
  });
});

describe("dayAndClock", () => {
  const now = new Date("2026-12-02T12:00:00Z");

  it("dayAndClock_ThisYear_IsTheDayAndTheTimeWithSeconds", () => {
    expect(dayAndClock("2026-12-02T10:02:29.421Z", now)).toBe("Dec 2 10:02:29");
  });

  it("dayAndClock_AnotherYear_AddsTheYear", () => {
    expect(dayAndClock("2025-12-31T23:59:59Z", now)).toBe("Dec 31 2025 23:59:59");
  });

  it("dayAndClock_DisplayZone_IsTheDayAndTimeThere", () => {
    setDisplayZone("Europe/Berlin");

    expect(dayAndClock("2026-12-01T23:30:05Z", now)).toBe("Dec 2 00:30:05");
  });

  it("dayAndClock_MidnightInTheZone_ChangesTheDay", () => {
    setDisplayZone("America/New_York");

    expect(dayAndClock("2026-12-02T04:59:59Z", now)).toBe("Dec 1 23:59:59");
    expect(dayAndClock("2026-12-02T05:00:00Z", now)).toBe("Dec 2 00:00:00");
  });

  it("dayAndClock_NewYearInTheZone_ComparesTheZonesYear", () => {
    setDisplayZone("Europe/Berlin");
    const newYear = new Date("2026-12-31T23:30:00Z");

    expect(dayAndClock("2026-12-31T22:00:00Z", newYear)).toBe("Dec 31 2026 23:00:00");
  });
});

describe("orderWords", () => {
  it("orderWords_EveryOrder_SaysWhatComesFirst", () => {
    expect(orderWords("worst")).toBe("Worst first");
    expect(orderWords("newest")).toBe("Newest first");
    expect(orderWords("start")).toBe("Oldest first");
    expect(orderWords("status")).toBe("OK first, fastest");
    expect(orderWords("-duration")).toBe("Slowest first");
    expect(orderWords("duration")).toBe("Fastest first");
    expect(orderWords("name")).toBe("Operation A–Z");
    expect(orderWords("-name")).toBe("Operation Z–A");
    expect(orderWords("service")).toBe("Service A–Z");
    expect(orderWords("-service")).toBe("Service Z–A");
    expect(orderWords("-spans")).toBe("Most spans first");
    expect(orderWords("spans")).toBe("Fewest spans first");
  });
});

describe("the chips' choices", () => {
  it("offer every show, both orders, and duration bands", () => {
    expect(showChoices.map(([value]) => value)).toEqual(["all", "failed", "slow", "failed-slow", "ok"]);
    expect(orderChoices.map(([value]) => value)).toEqual(["worst", "newest"]);
    expect(durationChoices[0]).toEqual([null, "Any"]);
    expect(durationChoices.map(([value]) => value)).toContain(300);
  });
});

describe("boxWords", () => {
  it("boxWords_Box_SaysItsTimeSpanAndItsDurations", () => {
    expect(boxWords({ from: "2026-11-09T10:20:00Z", to: "2026-11-09T10:30:00Z", low: 200, high: 1500 })).toBe(
      "10:20 – 10:30 · 200 ms – 1.50 s",
    );
  });
});
