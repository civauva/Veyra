import { describe, expect, it } from "vitest";

import type { AlertListItem, ServerEvent } from "../../../api/types";
import { serverOverview } from "../../../metrics/database/testServerOverview";
import { issueMarks, issuesOf, windowFigures, type Issue } from "./performanceWindow";

const starts = serverOverview.performance.starts;

/** An event of the range. */
function event(at: string, name: string, severity: ServerEvent["severity"] = "warning"): ServerEvent {
  return { at, name, severity, words: `${name} happened`, error: 0, errorSeverity: 0, wait: "", message: "" };
}

/** An alert opened at a moment. */
function alert(openedAt: string, resolvedAt: string | null = null): AlertListItem {
  return {
    id: "a1",
    rule: "database-cpu",
    environment: null,
    block: { kind: "database", name: "microsoft.sql_server sql-prod-01", part: null },
    severity: "Warning",
    worst: "Warning",
    value: 0.92,
    peak: 0.95,
    peakAt: null,
    threshold: 0.9,
    windowSeconds: 300,
    openedAt,
    updatedAt: openedAt,
    resolvedAt,
    area: null,
  } as unknown as AlertListItem;
}

describe("performanceWindow", () => {
  it("issuesOf_AlertsAndEvents_AreIssuesInTimeOrderWithinTheRangeEachLeadingToItself", () => {
    const issues = issuesOf(
      [alert(starts[5] as string), alert("2020-01-01T00:00:00.000Z")],
      [event(starts[2] as string, "Deadlock"), event(starts[9] as string, "Error", "caution")],
      { from: serverOverview.from, to: serverOverview.to },
      (area, window) => `/${area}?${window ? `${window.from}~${window.to}` : ""}`,
    );

    expect(issues.map((one) => one.kind)).toEqual(["event", "alert", "event"]);
    // An event says what it means in words, not by its name in system_health.
    expect(issues[0]).toMatchObject({ at: starts[2], label: "Deadlock happened", tone: "warn", count: 1 });
    expect(issues[1]?.href).toBe("/alerts/a1");
    expect(issues[2]?.tone).toBe("advice");
    expect(issues[0]?.href).toMatch(/^\/events\?/);
  });

  it("issuesOf_TheSameEventAgainAndAgain_IsOneIssueThatCountsThemAndOpensAllOfThem", () => {
    const first = Date.parse(starts[4] as string);
    const at = (minutes: number) => new Date(first + minutes * 60_000).toISOString();
    const issues = issuesOf(
      [],
      [
        event(at(0), "security_error_ring_buffer_recorded", "caution"),
        event(at(1), "security_error_ring_buffer_recorded", "caution"),
        event(at(3), "security_error_ring_buffer_recorded", "caution"),
        event(at(50), "security_error_ring_buffer_recorded", "caution"),
      ],
      { from: serverOverview.from, to: serverOverview.to },
      (area, window) => `/${area}?${window ? `${window.from}~${window.to}` : ""}`,
    );

    // Three within minutes of each other are one run; the fourth, much later, is a run of its own.
    expect(issues.map((one) => one.count)).toEqual([3, 1]);
    expect(issues[0]).toMatchObject({ at: at(0), until: at(3) });
    expect(issues[0]?.href).toBe(`/events?${at(-5)}~${at(8)}`);
  });

  it("issueMarks_IssuesInOneHour_AreOneMarkThatCountsThem", () => {
    const issues: Issue[] = [
      {
        at: starts[3] as string,
        until: starts[3] as string,
        count: 1,
        kind: "event",
        label: "Deadlock",
        tone: "warn",
        href: "/e",
      },
      {
        at: starts[3] as string,
        until: starts[3] as string,
        count: 1,
        kind: "alert",
        label: "CPU high",
        tone: "warn",
        href: "/a",
      },
      {
        at: starts[7] as string,
        until: starts[7] as string,
        count: 1,
        kind: "event",
        label: "Error 823",
        tone: "bad",
        href: "/e",
      },
    ];

    const marks = issueMarks(issues, starts, serverOverview.performance.bucketSeconds);

    expect(marks).toEqual([
      { at: starts[3], label: "2 issues", count: 2, tone: "warn" },
      { at: starts[7], label: "Error 823", count: 1, tone: "bad" },
    ]);
  });

  it("windowFigures_AWindow_AreTheAverageAndPeakOfItsHours", () => {
    const figures = windowFigures(serverOverview, { from: starts[0] as string, to: starts[2] as string });
    const cpu = serverOverview.performance.cpu.slice(0, 2) as number[];

    expect(figures.cpu?.average).toBeCloseTo(cpu.reduce((sum, value) => sum + value, 0) / cpu.length, 6);
    expect(figures.cpu?.peak).toBeCloseTo(Math.max(...cpu), 6);
    expect(figures.hours).toBe(2);
  });
});
