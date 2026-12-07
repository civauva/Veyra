import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { setDisplayZone } from "../time/zone";
import { alertFigures, alertState, blockLink, jobLink } from "./alertFigures";
import { openDiskFilling, openCritical, resolvedLatency } from "./testAlerts";

beforeEach(() => setDisplayZone("UTC"));

afterEach(() => setDisplayZone("UTC"));

describe("alertFigures", () => {
  it("alertFigures_DiskAlert_TellsUseGrowthFullInAndThreshold", () => {
    const figures = alertFigures(openDiskFilling);

    expect(figures.map((figure) => figure.label)).toEqual(["Used now", "Growing", "Full in", "Threshold"]);
    expect(figures[0]).toMatchObject({ value: "86%", detail: "80 GB of 93 GB", tone: "warn" });
    expect(figures[1]?.value).toBe("1.5 pt a day");
    expect(figures[2]).toMatchObject({ value: "9 days", detail: "Nov 19, at this pace" });
    expect(figures[3]?.value).toBe("14 days");
  });

  it("alertFigures_YesOrNoRuleResolved_TellsTheStateWhenItBeganAndWhenItWasBack", () => {
    // SQL Server Agent stopped for a minute: the rule measures 1 while stopped and 0 once running (VEY-86).
    const figures = alertFigures({
      ...openCritical,
      rule: "db-agent-stopped",
      value: 0,
      peak: 1,
      threshold: 1,
      openedAt: "2026-11-27T16:24:00Z",
      updatedAt: "2026-11-27T16:25:00Z",
      resolvedAt: "2026-11-27T16:25:00Z",
      block: { kind: "database", name: "microsoft.sql_server sql-prod-01", part: null, id: "database:sql-prod-01" },
    });

    expect(figures.map((figure) => figure.label)).toEqual(["At the end", "Began", "Back to normal", "Lasted"]);
    expect(figures[0]).toMatchObject({ value: "Running" });
    expect(figures[1]).toMatchObject({ value: "16:24", detail: "Stopped" });
    expect(figures[2]).toMatchObject({ value: "16:25" });
    expect(figures[3]).toMatchObject({ value: "1 min" });
    expect(figures.map((figure) => String(figure.value))).not.toContain("yes");
  });

  it("alertFigures_YesOrNoRuleOpen_SaysItIsNotBackYet", () => {
    const figures = alertFigures({
      ...openCritical,
      rule: "db-agent-stopped",
      value: 1,
      peak: 1,
      threshold: 1,
      openedAt: "2026-11-27T16:24:00Z",
      updatedAt: "2026-11-27T16:32:00Z",
      resolvedAt: null,
    });

    expect(figures.map((figure) => figure.label)).toEqual(["Now", "Since", "Back to normal", "Open for"]);
    expect(figures[0]).toMatchObject({ value: "Stopped", detail: "checked at 16:32", tone: "bad" });
    expect(figures[2]).toMatchObject({ value: "not yet" });
  });

  it("alertFigures_ErrorRateAlert_TellsNowPeakThresholdAndOpenFor", () => {
    const figures = alertFigures(openCritical);

    expect(figures.map((figure) => figure.label)).toEqual(["Now", "Peak", "Threshold", "Open for"]);
    expect(figures[0]).toMatchObject({ value: "21.6%", tone: "bad" });
    expect(figures[1]).toMatchObject({ value: "24.1%", detail: "at 07:12" });
    expect(figures[3]).toMatchObject({ value: "36 min", detail: "since 06:58" });
  });

  it("alertFigures_ResolvedAlert_TellsTheEndAndHowLongItLasted", () => {
    const figures = alertFigures(resolvedLatency);

    expect(figures.map((figure) => figure.label)).toEqual(["At the end", "Peak", "Threshold", "Lasted"]);
    expect(figures[0]?.tone).toBeUndefined();
    expect(figures[3]).toMatchObject({ value: "25 min", detail: "21:40–22:05" });
  });

  it("alertFigures_EveryFigure_ExplainsItself", () => {
    for (const alert of [openDiskFilling, openCritical, resolvedLatency]) {
      expect(alertFigures(alert).every((figure) => figure.help.length > 20)).toBe(true);
    }
  });
});

describe("alertState", () => {
  it("alertState_OpenAndResolved_AreWordedWithTheirTone", () => {
    expect(alertState(openCritical)).toEqual({ words: "Critical · open", tone: "bad" });
    expect(alertState(openDiskFilling)).toEqual({ words: "Warning · open", tone: "warn" });
    expect(alertState(resolvedLatency)).toEqual({ words: "Resolved", tone: "off" });
  });
});

describe("blockLink", () => {
  it("blockLink_EachKind_LeadsToItsScreen", () => {
    expect(blockLink(openCritical.block)).toEqual({
      to: "/services/payments-gateway",
      label: "Open payments-gateway",
    });
    expect(blockLink(openDiskFilling.block)).toEqual({ to: "/hosts/web-01", label: "Open host web-01" });
  });
});

describe("jobLink", () => {
  const block = {
    kind: "service" as const,
    name: "CustomerSync",
    part: "Nightly sync",
    id: "service:production/CustomerSync",
  };
  const times = {
    openedAt: "2026-11-26T02:10:00.000Z",
    updatedAt: "2026-11-26T09:00:00.000Z",
    resolvedAt: null,
  };

  it("jobLink_FailedJob_OpensTheRunsOfTheJobsOwnPageFromADayBeforeItOpened", () => {
    expect(jobLink({ rule: "job-failed", block, jobId: "WyJ0cmFjZSJd-_", ...times })).toEqual({
      to: "/jobs/WyJ0cmFjZSJd-_/runs?from=2026-11-25T02%3A10%3A00.000Z&to=2026-11-26T09%3A05%3A00.000Z",
      label: "Open the job Nightly sync",
    });
  });

  it("jobLink_ResolvedAlert_EndsTheRangeAfterItResolved", () => {
    const link = jobLink({
      rule: "job-failed",
      block,
      jobId: "WyJ0cmFjZSJd-_",
      ...times,
      resolvedAt: "2026-11-27T02:20:00.000Z",
    });

    expect(link?.to).toContain("&to=2026-11-27T02%3A25%3A00.000Z");
  });

  it("jobLink_FailedJobWithoutAnId_LeadsToTheJobsFoundByItsName", () => {
    expect(jobLink({ rule: "job-failed", block, ...times })).toEqual({
      to: "/jobs?q=Nightly+sync&from=2026-11-25T02%3A10%3A00.000Z&to=2026-11-26T09%3A05%3A00.000Z",
      label: "Open the job Nightly sync",
    });
  });

  it("jobLink_OtherRule_IsNone", () => {
    expect(jobLink(openCritical)).toBeNull();
  });
});
