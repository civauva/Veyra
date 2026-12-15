import { afterEach, describe, expect, it } from "vitest";

import type { AlertDetails, AlertRule } from "../api/types";
import { forgetDisplayNames, seedDisplayNames } from "../things/useDisplayNames";
import { catalogRuleIds, setRuleCatalog } from "./ruleCatalog";
import { ruleGuidance } from "./ruleGuidance";
import { integrityRule, openIntegrity, openCritical } from "./testAlerts";

/** An alert of a rule about a block, with the rest from a known alert. */
function alertOf(rule: AlertRule, kind: AlertDetails["block"]["kind"], name: string, part: string | null) {
  return { ...openCritical, rule, block: { kind, name, part, id: `${kind}:production/${name}` } };
}

const builtIn: [AlertRule, AlertDetails["block"]["kind"], string, string | null][] = [
  ["error-rate", "service", "payments-gateway", null],
  ["latency-p95", "service", "checkout-web", null],
  ["disk-space", "host", "web-01", "/"],
  ["disk-filling", "host", "web-01", "/var"],
  ["container-restarts", "container", "shop-api", "web-01"],
  ["container-memory", "container", "shop-api", "web-01"],
  ["db-blocking", "database", "microsoft.sql_server sql-prod-01", null],
  ["db-deadlocks", "database", "postgresql pg-01", null],
  ["db-long-query", "database", "microsoft.sql_server sql-prod-01", "Sales"],
  ["db-backup-age", "database", "microsoft.sql_server sql-prod-01", "Sales"],
  ["db-agent-job", "database", "microsoft.sql_server sql-prod-01", "Nightly backup"],
  ["db-connections", "database", "postgresql pg-01", null],
  ["db-wraparound", "database", "postgresql pg-01", "orders"],
  ["agent-loss", "host", "web-01", null],
  ["agent-outdated", "host", "sqlprod-agent", null],
  ["job-failed", "service", "CustomerSync", "Nightly sync"],
];

describe("ruleGuidance", () => {
  it.each(builtIn)("says what %s means and how to fix it", (rule, kind, name, part) => {
    const guidance = ruleGuidance(alertOf(rule, kind, name, part));

    expect(guidance?.meaning).toMatch(/\w/);
    expect(guidance?.steps.length).toBeGreaterThan(0);
    expect(guidance?.steps.every((step) => step.text.length > 0)).toBe(true);
  });

  it("covers every built-in rule", () => {
    const named = new Set(builtIn.map(([rule]) => rule));
    const all: AlertRule[] = [
      "error-rate",
      "latency-p95",
      "disk-space",
      "disk-filling",
      "container-restarts",
      "container-memory",
      "db-blocking",
      "db-deadlocks",
      "db-long-query",
      "db-backup-age",
      "db-agent-job",
      "db-connections",
      "db-wraparound",
      "agent-loss",
      "agent-outdated",
      "job-failed",
    ];

    expect(all.filter((rule) => !named.has(rule))).toEqual([]);
    expect(all.some((rule) => (catalogRuleIds as readonly string[]).includes(rule))).toBe(false);
  });

  it("tells what an agent losing telemetry means for its host, without asking to read the agent's log", () => {
    const guidance = ruleGuidance(alertOf("agent-loss", "host", "web-01", null));

    expect(guidance?.meaning).toContain("web-01");
    expect(guidance?.meaning).toMatch(/gaps/);
    expect(guidance?.steps.map((step) => step.text).join(" ")).toMatch(/memory/);
    expect(guidance?.steps.some((step) => step.script?.includes("Restart-Service veyra-agent"))).toBe(true);
  });

  it("tells how to update an outdated agent on its machine, keeping its key (VEY-127)", () => {
    const guidance = ruleGuidance(alertOf("agent-outdated", "host", "sqlprod-agent", null));
    const steps = guidance?.steps.map((step) => step.text).join(" ") ?? "";

    expect(guidance?.meaning).toContain("sqlprod-agent");
    expect(steps).toMatch(/Settings → Agents/);
    expect(steps).toMatch(/key/);
    expect(guidance?.steps.some((step) => step.script?.includes("Update-VeyraAgent"))).toBe(true);
    expect(guidance?.steps.some((step) => step.script?.includes("--update"))).toBe(true);
  });

  it("tells what a failed job means and leads to its failed run, its trace, and its logs", () => {
    const guidance = ruleGuidance(alertOf("job-failed", "service", "CustomerSync", "Nightly sync"));
    const steps = guidance?.steps.map((step) => step.text).join(" ") ?? "";

    expect(guidance?.meaning).toContain("Nightly sync");
    expect(guidance?.meaning).toContain("CustomerSync");
    expect(steps).toMatch(/Runs/);
    expect(steps).toMatch(/trace/);
    expect(steps).toMatch(/succeeds/);
    expect(steps).toMatch(/no run in 30 days/);
  });

  it("gives the steps of the server's own engine", () => {
    const sqlServer = ruleGuidance(alertOf("db-blocking", "database", "microsoft.sql_server sql-prod-01", null));
    const postgres = ruleGuidance(alertOf("db-blocking", "database", "postgresql pg-01", null));

    expect(sqlServer?.steps.some((step) => step.script?.includes("sys.dm_exec_requests"))).toBe(true);
    expect(postgres?.steps.some((step) => step.script?.includes("pg_blocking_pids"))).toBe(true);
  });

  it("fills a catalog rule's guidance with the server and part, safe inside quotes and brackets", () => {
    setRuleCatalog([
      {
        ...integrityRule,
        meaning: "{server}: {part} is old.",
        steps: [{ text: "Check {part}.", script: "DBCC CHECKDB (N'{part}');\nALTER DATABASE [{part}] SET ONLINE;" }],
      },
    ]);
    const alert = { ...openIntegrity, block: { ...openIntegrity.block, part: "Bob's ]db" } };

    const guidance = ruleGuidance(alert);

    expect(guidance?.meaning).toBe("SQL Server PC-DRAZAN-2023: Bob's ]db is old.");
    expect(guidance?.steps[0]?.text).toBe("Check Bob's ]db.");
    expect(guidance?.steps[0]?.script).toBe("DBCC CHECKDB (N'Bob''s ]db');\nALTER DATABASE [Bob's ]]db] SET ONLINE;");
  });

  it("has no guidance for a catalog rule until the catalog has answered", () => {
    setRuleCatalog([]);

    expect(ruleGuidance(openIntegrity)).toBeNull();
  });
});

describe("display names in guidance (VEY-256)", () => {
  afterEach(() => forgetDisplayNames());

  it("says what an alert means with the display name, and keeps the name in telemetry in commands", () => {
    seedDisplayNames([
      { kind: "service", name: "vpower2-api", displayName: "VPower API" },
      { kind: "host", name: "web-01", displayName: "Web server" },
    ]);

    expect(ruleGuidance(alertOf("error-rate", "service", "vpower2-api", null))?.meaning).toMatch(
      /^VPower API logs a large share of errors/,
    );

    const restarts = ruleGuidance(alertOf("container-restarts", "container", "shop-api", "web-01"));

    expect(restarts?.meaning).toMatch(/^Container shop-api on Web server keeps restarting/);
    expect(restarts?.steps.some((one) => one.script?.includes("docker logs --tail 100 shop-api"))).toBe(true);
  });
});
