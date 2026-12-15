import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  alertTitle,
  containerName,
  containerPath,
  databasePath,
  formatDays,
  formatDiskShare,
  formatMeasure,
  formatThreshold,
  ruleMeasures,
  ruleName,
  ruleOrder,
  ruleSentence,
  ruleSummary,
  serverName,
  subjectLabel,
} from "./ruleWords";
import { forgetDisplayNames, seedDisplayNames } from "../things/useDisplayNames";
import { setLogRules } from "./logRules";
import { importerRule } from "./testLogRules";

const service = { kind: "service" as const, name: "checkout-web", part: null };
const disk = { kind: "host" as const, name: "web-01", part: "/" };

describe("formatDays", () => {
  it.each([
    [9.2, "9 days"],
    [1.2, "1 day"],
    [0.3, "less than a day"],
    [365, "not filling"],
  ])("says %d as %s", (days, expected) => {
    expect(formatDays(days)).toBe(expected);
  });
});

describe("formatDiskShare", () => {
  it("rounds to whole percent but keeps a decimal just below full", () => {
    expect(formatDiskShare(0.861)).toBe("86%");
    expect(formatDiskShare(0.996)).toBe("99.6%");
    expect(formatDiskShare(1)).toBe("100%");
  });
});

describe("formatMeasure", () => {
  it("speaks each rule's unit", () => {
    expect(formatMeasure("error-rate", 0.062)).toBe("6.2%");
    expect(formatMeasure("latency-p95", 3.4)).toBe("3.4 s");
    expect(formatMeasure("disk-space", 0.91)).toBe("91%");
    expect(formatMeasure("disk-filling", 9)).toBe("9 days");
  });
});

describe("alertTitle", () => {
  it("names what is wrong while open", () => {
    expect(alertTitle("disk-filling", disk, 9.2, false)).toBe("Disk / on web-01 is full in 9 days");
    expect(alertTitle("disk-space", { ...disk, part: "/var/log" }, 0.91, false)).toBe(
      "Disk /var/log on web-01 is 91% full",
    );
    expect(alertTitle("latency-p95", service, 3.4, false)).toBe("checkout-web answers slowly: p95 3.4 s");
    expect(alertTitle("error-rate", { ...service, name: "payments" }, 0.216, false)).toBe("payments logs 21.6% errors");
  });

  it("names the worst it was once resolved", () => {
    expect(alertTitle("latency-p95", service, 3.4, true)).toBe("checkout-web answered slowly: p95 3.4 s");
    expect(alertTitle("disk-space", disk, 0.92, true)).toBe("Disk / on web-01 was 92% full");
    expect(alertTitle("disk-filling", disk, 9, true)).toBe("Disk / on web-01 was filling: full in 9 days");
    expect(alertTitle("error-rate", service, 0.012, true)).toBe("checkout-web logged 1.2% errors");
  });
});

describe("rule lines", () => {
  it("summarises each rule under an alert", () => {
    expect(ruleSummary("error-rate", 0.05, 300)).toBe("Error rate · above 5% for 5 min");
    expect(ruleSummary("latency-p95", 1, 300)).toBe("Latency · p95 above 1 s for 5 min");
    expect(ruleSummary("disk-space", 0.9, 300)).toBe("Disk space · above 90% in use");
    expect(ruleSummary("disk-filling", 14, 86400)).toBe("Disk filling · full within 14 days");
  });

  it("says each rule in a sentence", () => {
    expect(ruleSentence("disk-filling", "Warning", 14, 86400)).toBe(
      "Built-in rule: warning when a disk is full within 14 days at the pace of the last day.",
    );
    expect(ruleSentence("latency-p95", "Critical", 3, 300)).toBe(
      "Built-in rule: critical when the p95 of requests is 3 s or more over 5 minutes.",
    );
  });

  it("names the rules, subjects, and thresholds", () => {
    expect(ruleName("disk-filling")).toBe("Disk filling");
    expect(subjectLabel(disk)).toBe("web-01 · /");
    expect(subjectLabel(service)).toBe("checkout-web");
    expect(formatThreshold("disk-filling", 3)).toBe("within 3 days");
    expect(formatThreshold("latency-p95", 1)).toBe("1 s");
  });
});

describe("database rules", () => {
  const backup = { kind: "database" as const, name: "microsoft.sql_server sql-prod-01", part: "shop" };
  const server = { kind: "database" as const, name: "microsoft.sql_server sql-prod-01", part: null };

  it("names the server and its part in words", () => {
    expect(alertTitle("db-backup-age", backup, 31 * 3600, false)).toBe(
      "SQL Server sql-prod-01: shop has no full backup for 1 d 7 h",
    );
    expect(alertTitle("db-long-query", backup, 840, false)).toBe(
      "SQL Server sql-prod-01: a query in shop has run for 14 min",
    );
    expect(alertTitle("db-blocking", server, 3, false)).toBe("SQL Server sql-prod-01: 3 sessions are blocked");
    expect(alertTitle("db-deadlocks", server, 1, true)).toBe("SQL Server sql-prod-01: 1 deadlock in 15 min");
    expect(subjectLabel(backup)).toBe("SQL Server sql-prod-01 · shop");
  });

  it("measures and links each rule", () => {
    expect(formatMeasure("db-agent-job", 1)).toBe("failed");
    expect(formatMeasure("db-backup-age", 26 * 3600)).toBe("1 d 2 h");
    expect(ruleSummary("db-deadlocks", 1, 900)).toBe("Deadlocks · 1 deadlock or more in 15 min");
    expect(databasePath(server.name)).toBe("/databases/microsoft.sql_server/sql-prod-01");
    expect(serverName("postgresql pg-main:5432")).toBe("PostgreSQL pg-main:5432");
  });
});

describe("PostgreSQL rules", () => {
  const server = { kind: "database" as const, name: "postgresql pg-main", part: null };
  const shop = { ...server, part: "shop" };

  it("names the server and the database in words", () => {
    expect(alertTitle("db-connections", server, 0.86, false)).toBe(
      "PostgreSQL pg-main: connections at 86% of the maximum",
    );
    expect(alertTitle("db-connections", server, 0.91, true)).toBe(
      "PostgreSQL pg-main: connections were at 91% of the maximum",
    );
    expect(alertTitle("db-wraparound", shop, 0.52, false)).toBe(
      "PostgreSQL pg-main: shop is at 52% of transaction ID wraparound",
    );
    expect(alertTitle("db-wraparound", shop, 0.76, true)).toBe(
      "PostgreSQL pg-main: shop was at 76% of transaction ID wraparound",
    );
    expect(alertTitle("db-blocking", server, 2, false)).toBe("PostgreSQL pg-main: 2 sessions are blocked");
  });

  it("measures, names, and explains each rule", () => {
    expect(ruleName("db-connections")).toBe("Connections");
    expect(ruleName("db-wraparound")).toBe("Wraparound");
    expect(formatMeasure("db-connections", 0.8)).toBe("80%");
    expect(formatMeasure("db-wraparound", 0.5)).toBe("50%");
    expect(ruleSummary("db-connections", 0.9, 300)).toBe("Connections · above 90% of the maximum");
    expect(ruleSummary("db-wraparound", 0.5, 300)).toBe("Wraparound · transaction ID age above 50% of the limit");
    expect(ruleSentence("db-connections", "Warning", 0.8, 300)).toBe(
      "Built-in rule: warning when 80% or more of the server's maximum connections are in use.",
    );
    expect(ruleSentence("db-wraparound", "Critical", 0.75, 300)).toBe(
      "Built-in rule: critical when a database's oldest transaction ID is 75% or more of the way to wraparound. " +
        "A vacuum that freezes old rows clears it.",
    );
    expect(ruleOrder).toContain("db-connections");
    expect(ruleOrder).toContain("db-wraparound");
  });
});

describe("the agent-loss rule (VEY-94)", () => {
  const host = { kind: "host" as const, name: "web-01", part: null };

  it("names the host's agent and how often it lost telemetry", () => {
    expect(ruleName("agent-loss")).toBe("Agent losing telemetry");
    expect(formatMeasure("agent-loss", 3)).toBe("3 times");
    expect(alertTitle("agent-loss", host, 3, false)).toBe("The Veyra agent on web-01 is losing telemetry");
    expect(alertTitle("agent-loss", host, 3, true)).toBe("The Veyra agent on web-01 was losing telemetry");
    expect(ruleSummary("agent-loss", 1, 600)).toBe("Agent losing telemetry · refused or dropped in 10 min");
    expect(ruleSentence("agent-loss", "Warning", 1, 600)).toBe(
      "Built-in rule: warning when a Veyra agent refuses or drops telemetry. It clears after 10 minutes without a loss.",
    );
    expect(ruleOrder).toContain("agent-loss");
  });
});

describe("the agent-outdated rule (VEY-127)", () => {
  const host = { kind: "host" as const, name: "sqlprod-agent", part: null };

  it("names the host's agent and how many releases it is behind", () => {
    expect(ruleName("agent-outdated")).toBe("Agent outdated");
    expect(formatMeasure("agent-outdated", 1)).toBe("1 release behind");
    expect(formatMeasure("agent-outdated", 3)).toBe("3 releases behind");
    expect(alertTitle("agent-outdated", host, 2, false)).toBe("The Veyra agent on sqlprod-agent is outdated");
    expect(alertTitle("agent-outdated", host, 2, true)).toBe("The Veyra agent on sqlprod-agent was outdated");
    expect(ruleSummary("agent-outdated", 1, 600)).toBe("Agent outdated · installed with an older Veyra");
    expect(ruleSentence("agent-outdated", "Advice", 1, 600)).toBe(
      "Built-in rule: advice when a Veyra agent runs an older release than this Veyra installs. It clears once the agent is updated.",
    );
    expect(ruleOrder).toContain("agent-outdated");
  });
});

describe("container rules", () => {
  const container = { kind: "container" as const, name: "shop-api", part: "web-01" };

  it("names the container and its host in words", () => {
    expect(alertTitle("container-restarts", container, 3, false)).toBe(
      "Container shop-api on web-01 restarted 3 times in 15 minutes",
    );
    expect(alertTitle("container-memory", container, 0.93, false)).toBe(
      "Container shop-api on web-01 uses 93% of its memory limit",
    );
    expect(alertTitle("container-memory", container, 0.96, true)).toBe(
      "Container shop-api on web-01 used 96% of its memory limit",
    );
    expect(alertTitle("container-restarts", { ...container, part: null }, 1, true)).toBe(
      "Container shop-api restarted 1 time in 15 minutes",
    );
    expect(subjectLabel(container)).toBe("shop-api · web-01");
  });

  it("measures, names, and links each rule", () => {
    expect(ruleName("container-restarts")).toBe("Container restarts");
    expect(ruleName("container-memory")).toBe("Container memory");
    expect(formatMeasure("container-restarts", 1)).toBe("1 restart");
    expect(formatMeasure("container-memory", 0.9)).toBe("90%");
    expect(ruleSummary("container-restarts", 2, 900)).toBe("Container restarts · 2 restarts or more in 15 min");
    expect(ruleSummary("container-memory", 0.95, 300)).toBe("Container memory · above 95% of its limit");
    expect(ruleSentence("container-restarts", "Warning", 2, 900)).toBe(
      "Built-in rule: warning at 2 restarts or more in 15 minutes. It clears after 15 minutes without one.",
    );
    expect(ruleSentence("container-memory", "Critical", 0.95, 300)).toBe(
      "Built-in rule: critical when a container uses 95% or more of its memory limit.",
    );
    expect(containerPath(container)).toBe("/containers/web-01/shop-api");
    expect(containerPath({ ...container, part: null })).toBe("/containers?search=shop-api");
  });
});

describe("the failed-job rule (ADR 0059)", () => {
  const job = { kind: "service" as const, name: "CustomerSync", part: "Nightly sync" };

  it("names the job and the service that runs it", () => {
    expect(ruleName("job-failed")).toBe("Failed job");
    expect(formatMeasure("job-failed", 1)).toBe("failed");
    expect(formatMeasure("job-failed", 0)).toBe("succeeded");
    expect(alertTitle("job-failed", job, 1, false)).toBe("CustomerSync: job Nightly sync failed");
    expect(alertTitle("job-failed", job, 1, true)).toBe("CustomerSync: job Nightly sync had failed");
    expect(subjectLabel(job)).toBe("CustomerSync · Nightly sync");
  });

  it("says what it measures and when it clears", () => {
    expect(ruleSummary("job-failed", 1, 86_400)).toBe("Failed job · the latest finished run failed");
    expect(ruleSentence("job-failed", "Warning", 1, 86_400)).toBe(
      "Built-in rule: warning when the latest finished run of a traced job failed. A later run that succeeds clears it.",
    );
    expect(ruleMeasures("job-failed", 86_400)).toBe("The latest finished run of a traced job");
    expect(formatThreshold("job-failed", 1)).toBe("failed");
    expect(ruleOrder).toContain("job-failed");
  });
});

describe("formatThreshold for a rule on a log query", () => {
  it("formatThreshold_LogRuleKnown_SaysItsComparison", () => {
    setLogRules([importerRule]);

    expect(formatThreshold(importerRule.rule, 1)).toBe("fewer than 1 line");
  });

  it("formatThreshold_LogRuleNotYetRead_SaysTheLines", () => {
    setLogRules([]);

    expect(formatThreshold("log:00000000-0000-4000-8000-000000000000", 5)).toBe("5 lines");
  });
});

describe("the not-reporting rule (VEY-249)", () => {
  const server = { kind: "database" as const, name: "microsoft.sql_server sql01", part: null };
  const host = { kind: "host" as const, name: "web-01", part: null };

  it("names the server or host that went silent, and for how long once it reports again", () => {
    expect(ruleName("not-reporting")).toBe("Not reporting");
    expect(formatMeasure("not-reporting", 7)).toBe("7 minutes");
    expect(alertTitle("not-reporting", server, 7, false)).toBe("SQL Server sql01 stopped reporting");
    expect(alertTitle("not-reporting", host, 7, false)).toBe("web-01 stopped reporting");
    expect(alertTitle("not-reporting", host, 12, true)).toBe("web-01 was silent for 12 minutes");
    expect(ruleSummary("not-reporting", 5, 300)).toBe("Not reporting · no figures for 5 min");
    expect(ruleSentence("not-reporting", "Critical", 5, 300)).toBe(
      "Built-in rule: critical when a database server or host sends no figures for 5 minutes, a warning when the " +
        "server answers but refuses Veyra's agent. It clears once figures arrive again; until then, its other alerts " +
        "stay open.",
    );
    expect(ruleOrder).toContain("not-reporting");
  });
});

describe("display names in alert words (VEY-256)", () => {
  beforeEach(() =>
    seedDisplayNames([
      { kind: "service", name: "checkout-web", displayName: "Checkout" },
      { kind: "host", name: "web-01", displayName: "Web server" },
      { kind: "database", name: "microsoft.sql_server sql01", displayName: "Orders database" },
      { kind: "container", name: "web-01/shop-api", displayName: "Shop API" },
    ]),
  );

  afterEach(() => forgetDisplayNames());

  it("names a service, a host, a server, and a container by their display names", () => {
    expect(alertTitle("error-rate", service, 0.318, false)).toBe("Checkout logs 31.8% errors");
    expect(alertTitle("disk-space", disk, 0.95, false)).toBe("Disk / on Web server is 95% full");
    expect(
      alertTitle("not-reporting", { kind: "database", name: "microsoft.sql_server sql01", part: null }, 7, false),
    ).toBe("Orders database stopped reporting");
    expect(containerName({ kind: "container", name: "shop-api", part: "web-01" })).toBe("Shop API on Web server");
    expect(subjectLabel(service)).toBe("Checkout");
    expect(subjectLabel(disk)).toBe("Web server · /");
    expect(serverName("microsoft.sql_server sql01")).toBe("Orders database");
  });

  it("matches the name in telemetry without regard to case, as the rest of the app does", () => {
    expect(subjectLabel({ kind: "service", name: "Checkout-Web", part: null })).toBe("Checkout");
  });

  it("keeps the name in telemetry for a thing without a display name, and in paths", () => {
    expect(subjectLabel({ kind: "service", name: "vpower2-api", part: null })).toBe("vpower2-api");
    expect(databasePath("microsoft.sql_server sql01")).toBe("/databases/microsoft.sql_server/sql01");
  });
});
