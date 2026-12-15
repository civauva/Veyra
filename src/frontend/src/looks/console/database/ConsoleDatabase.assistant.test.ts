import { describe, expect, it } from "vitest";

import type { AlertLimit, AlertListItem, ServerOverview } from "../../../api/types";
import { Limits } from "../../../assistant/entry";
import { serverOverview } from "../../../metrics/database/testServerOverview";
import { sqlServerAssistant, type SqlServerPage } from "./ConsoleDatabase.assistant";

/** The limits as an installation has them by default. */
const limits = new Limits([
  rule("db-cpu", 0.8, 0.95),
  rule("db-blocking", 5, 20),
  rule("db-backup-age", 26 * 3600, 50 * 3600),
  rule("db-volume-space", 0.85, 0.95),
]);

function rule(name: string, warning: number, critical: number, patch: Partial<AlertLimit> = {}): AlertLimit {
  return {
    rule: name,
    advice: null,
    warning,
    critical,
    windowMinutes: 15,
    lowerIsWorse: false,
    enabled: true,
    ignored: false,
    ...patch,
  };
}

/** A server whose four Simple figures are as given; the rest as the test overview has them. */
function page(
  figures: { cpu?: number; blocked?: number; backup?: number; free?: number },
  alerts: AlertListItem[] = [],
): SqlServerPage {
  const base = serverOverview.figures;
  const overview: ServerOverview = {
    ...serverOverview,
    figures: {
      ...base,
      cpu: { ...base.cpu, value: figures.cpu ?? 0.3 },
      blocked: { ...base.blocked, value: figures.blocked ?? 0 },
      lastFullBackupSeconds: { ...base.lastFullBackupSeconds, value: figures.backup ?? 6 * 3600 },
      volumeFree: { ...base.volumeFree, value: figures.free ?? 0.4 },
    },
  };

  return { server: "sql-prod-01", overview, alerts };
}

function alert(severity: "Warning" | "Critical"): AlertListItem {
  return {
    id: "a1",
    rule: "db-backup-age",
    environment: null,
    block: { kind: "database", name: "microsoft.sql_server sql-prod-01", part: "orders", id: "database:/x" },
    severity,
    worst: severity,
    value: 30 * 3600,
    peak: 30 * 3600,
    peakAt: null,
    threshold: 26 * 3600,
    windowSeconds: 300,
    openedAt: "2026-12-08T02:00:00Z",
    updatedAt: "2026-12-08T08:00:00Z",
    resolvedAt: null,
  } as AlertListItem;
}

const read = (data: SqlServerPage, with_ = limits) => sqlServerAssistant.read(data, with_);

describe("the SQL Server's Assistant entry", () => {
  it("asks whether the server copes and says what it is", () => {
    const data = page({});

    expect(sqlServerAssistant.question(data)).toBe("Is sql-prod-01 coping, and is its data safe?");
    expect(sqlServerAssistant.about(data)).toContain("13 databases");
  });

  it("says it copes well when every figure is within its limit and nothing is open", () => {
    const reading = read(page({}));

    expect(reading.verdict).toMatchObject({ headline: "Coping well.", tone: "ok" });
    expect(["cpu", "blocked", "full-backup", "volume"].map((id) => reading.figures[id]?.tone)).toEqual([
      "ok",
      "ok",
      "ok",
      "ok",
    ]);
  });

  it.each([
    [0.79, "ok", "Plenty of room. Veyra warns from 80%."],
    [0.8, "warn", "Busy: Veyra warns from 80% and calls it critical from 95%."],
    [0.95, "bad", "Busy: Veyra warns from 80% and calls it critical from 95%."],
  ] as const)("reads CPU %d against its rule as %s", (cpu, tone, says) => {
    expect(read(page({ cpu })).figures.cpu).toEqual({ value: `${Math.round(cpu * 100)}%`, tone, says });
  });

  it.each([
    [25 * 3600, "ok"],
    [26 * 3600, "warn"],
    [50 * 3600, "bad"],
  ] as const)("reads a full backup %d seconds old as %s", (backup, tone) => {
    expect(read(page({ backup })).figures["full-backup"]?.tone).toBe(tone);
  });

  it.each([
    [0.16, "ok"],
    [0.15, "warn"],
    [0.05, "bad"],
  ] as const)("reads %d of the volume free against the share in use as %s", (free, tone) => {
    expect(read(page({ free })).figures.volume?.tone).toBe(tone);
  });

  it("names the limits it reads against, so a changed limit changes the words", () => {
    const stricter = new Limits([rule("db-cpu", 0.5, 0.7)]);

    expect(read(page({ cpu: 0.3 }), stricter).figures.cpu?.says).toBe("Plenty of room. Veyra warns from 50%.");
  });

  it("says a rule ignored here does not alert, instead of judging against it", () => {
    const ignored = new Limits([rule("db-backup-age", 3600, 7200, { ignored: true })]);
    const backup = read(page({ backup: 30 * 3600 }), ignored).figures["full-backup"];

    expect(backup?.tone).toBe("none");
    expect(backup?.says).toContain("ignored here");
  });

  it("names the worst open alert in the verdict, critical before warnings", () => {
    expect(read(page({}, [alert("Warning")])).verdict).toMatchObject({ headline: "Coping, one risk.", tone: "warn" });
    expect(read(page({}, [alert("Warning"), alert("Critical")])).verdict).toMatchObject({
      headline: "Needs you now.",
      tone: "bad",
    });
  });

  it("starts at what needs you when an alert is open, and says the list is not drawn when none is", () => {
    const open = read(page({}, [alert("Critical")]));

    expect(open.start).toBe("needs");
    expect(open.parts.needs).toMatch(/^One alert needs you, the worst first: .+ Each opens what it means/);
    expect(read(page({})).start).toBeUndefined();
    expect(read(page({})).parts.needs).toBe("Nothing needs you, so the list is not drawn.");
    expect(sqlServerAssistant.parts.map((part) => part.id)).toEqual([
      "state",
      "areas",
      "needs",
      "figures",
      "performance",
    ]);
  });

  it("names a figure past its limit when no alert is open yet", () => {
    const reading = read(page({ blocked: 3 }));

    expect(reading.verdict.tone).toBe("warn");
    expect(reading.verdict.text).toContain("wait on another's lock");
  });

  it("reads without limits, judging nothing it needs a limit for", () => {
    const reading = read(page({ cpu: 0.99 }), new Limits());

    expect(reading.figures.cpu).toMatchObject({ tone: "none", says: "SQL Server's share of the machine's CPU." });
  });
});

describe("sqlServerAssistant, a server that stopped reporting (VEY-249)", () => {
  it("read_NotReportingAlert_SaysTheFiguresAreTheLastThatArrived", () => {
    const silent: AlertListItem = {
      ...alert("Critical"),
      rule: "not-reporting",
      value: 7,
      block: { ...alert("Critical").block, part: null },
    };

    const reading = sqlServerAssistant.read(page({}, [alert("Warning"), silent]), limits);

    expect(reading.verdict.headline).toBe("Not reporting.");
    expect(reading.verdict.text).toContain("SQL Server sql-prod-01 stopped reporting");
    expect(reading.verdict.text).toContain("the last that arrived");
    expect(reading.verdict.tone).toBe("bad");
  });
});
