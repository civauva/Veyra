import { describe, expect, it } from "vitest";

import { postgresScript, sqlServerScript } from "./loginScripts";

/** The grants of docs/integrations/sqlserver.md, step 1, for a login named veyra_monitor. */
const serverGrants = [
  "GRANT VIEW SERVER STATE TO [veyra_monitor];",
  "GRANT VIEW ANY DEFINITION TO [veyra_monitor];",
  "GRANT CONNECT ANY DATABASE TO [veyra_monitor];",
  "GRANT SELECT ON dbo.backupset TO [veyra_monitor];",
  "GRANT SELECT ON dbo.sysjobs TO [veyra_monitor];",
  "GRANT SELECT ON dbo.sysjobhistory TO [veyra_monitor];",
  "GRANT EXECUTE ON dbo.agent_datetime TO [veyra_monitor];",
  "GRANT SELECT ON dbo.backupmediafamily TO [veyra_monitor];",
  "GRANT SELECT ON dbo.sysjobsteps TO [veyra_monitor];",
  "GRANT SELECT ON dbo.sysjobactivity TO [veyra_monitor];",
  "GRANT SELECT ON dbo.sysjobschedules TO [veyra_monitor];",
  "GRANT SELECT ON dbo.sysschedules TO [veyra_monitor];",
  "GRANT SELECT ON dbo.suspect_pages TO [veyra_monitor];",
  "GRANT SELECT ON dbo.log_shipping_monitor_primary TO [veyra_monitor];",
  "GRANT SELECT ON dbo.log_shipping_monitor_secondary TO [veyra_monitor];",
];

/** The error watch every SQL Server script ends its master part with (VEY-249). */
const errorWatch = [
  "-- The error watch: errors 825 and 833 about the disks, which SQL Server writes only to its error log.",
  "IF NOT EXISTS (SELECT 1 FROM sys.server_event_sessions WHERE name = N'veyra_errors')",
  "  CREATE EVENT SESSION [veyra_errors] ON SERVER ADD EVENT sqlserver.error_reported " +
    "(WHERE ([error_number] = (825) OR [error_number] = (833))) " +
    "ADD TARGET package0.ring_buffer (SET max_memory = 1024) WITH (STARTUP_STATE = ON);",
  "IF NOT EXISTS (SELECT 1 FROM sys.dm_xe_sessions WHERE name = N'veyra_errors')",
  "  ALTER EVENT SESSION [veyra_errors] ON SERVER STATE = START;",
  "GO",
];

describe("sqlServerScript", () => {
  const sql = { platform: "SqlServer", authentication: "sql", login: "veyra_monitor", password: "Abc123" } as const;

  it("sqlServerScript_SqlLogin_CreatesItWithThePasswordEnteredAndEveryGrant", () => {
    expect(sqlServerScript(sql)).toBe(
      [
        "-- Run this once in SQL Server Management Studio, connected as an administrator.",
        "-- It can run again: an existing login keeps its grants and takes this password.",
        "USE master;",
        "IF NOT EXISTS (SELECT 1 FROM sys.server_principals WHERE name = N'veyra_monitor')",
        "  CREATE LOGIN [veyra_monitor] WITH PASSWORD = N'Abc123';",
        "ELSE",
        "  ALTER LOGIN [veyra_monitor] WITH PASSWORD = N'Abc123';",
        "GRANT VIEW SERVER STATE TO [veyra_monitor];",
        "GRANT VIEW ANY DEFINITION TO [veyra_monitor];",
        "GRANT CONNECT ANY DATABASE TO [veyra_monitor];",
        "GO",
        "",
        ...errorWatch,
        "",
        "USE msdb;",
        "IF NOT EXISTS (SELECT 1 FROM sys.database_principals WHERE name = N'veyra_monitor')",
        "  CREATE USER [veyra_monitor] FOR LOGIN [veyra_monitor];",
        ...serverGrants.slice(3),
        "GO",
      ].join("\n"),
    );
  });

  it("sqlServerScript_GrantsOnly_BringsAnExistingLoginUpToDateWithoutItsPassword", () => {
    const script = sqlServerScript({ ...sql, password: "", part: "grants" });

    expect(script).not.toContain("CREATE LOGIN");
    expect(script).not.toContain("PASSWORD");
    expect(script).toContain("IF NOT EXISTS (SELECT 1 FROM sys.database_principals WHERE name = N'veyra_monitor')");

    for (const grant of serverGrants) {
      expect(script).toContain(grant);
    }

    expect(script).toContain(errorWatch.join("\n"));
  });

  it("sqlServerScript_WindowsLogin_CreatesItFromWindowsWithTheSameGrantsAndNoPassword", () => {
    const script = sqlServerScript({ ...sql, authentication: "ntlm", login: "CORP\\veyra_monitor", password: "x" });

    expect(script).toContain("IF NOT EXISTS (SELECT 1 FROM sys.server_principals WHERE name = N'CORP\\veyra_monitor')");
    expect(script).toContain("  CREATE LOGIN [CORP\\veyra_monitor] FROM WINDOWS;");
    expect(script).not.toContain("PASSWORD");
    expect(script).toContain("GRANT VIEW SERVER STATE TO [CORP\\veyra_monitor];");
  });

  it("sqlServerScript_IntegratedSignIn_NamesTheAgentsServiceAccount", () => {
    const script = sqlServerScript({ ...sql, authentication: "integrated", login: "CORP\\WEB01$", password: "" });

    expect(script).toContain("  CREATE LOGIN [CORP\\WEB01$] FROM WINDOWS;");
    expect(script).not.toContain("PASSWORD");
  });

  it("sqlServerScript_ManagedInstance_IsTheSameAsSqlServer", () => {
    expect(sqlServerScript({ ...sql, platform: "ManagedInstance" })).toBe(sqlServerScript(sql));
  });

  it("sqlServerScript_AzureSqlDatabase_CreatesAContainedUserInTheDatabaseAndTheDeadlockSession", () => {
    const script = sqlServerScript({ ...sql, platform: "AzureSqlDatabase", database: "orders" });

    expect(script).not.toContain("USE ");
    expect(script).toContain("-- Run this in the database orders, connected as its administrator.");
    expect(script).toContain("IF NOT EXISTS (SELECT 1 FROM sys.database_principals WHERE name = N'veyra_monitor')");
    expect(script).toContain("  CREATE USER [veyra_monitor] WITH PASSWORD = N'Abc123';");
    expect(script).toContain("  ALTER USER [veyra_monitor] WITH PASSWORD = N'Abc123';");
    expect(script).toContain("GRANT VIEW DATABASE STATE TO [veyra_monitor];");
    expect(script).toContain("GRANT VIEW DEFINITION TO [veyra_monitor];");
    expect(script).toContain(
      "IF NOT EXISTS (SELECT 1 FROM sys.database_event_sessions WHERE name = N'veyra_deadlocks')",
    );
    expect(script).toContain(
      "IF NOT EXISTS (SELECT 1 FROM sys.dm_xe_database_sessions WHERE name = N'veyra_deadlocks')",
    );
  });

  it("sqlServerScript_AzureSqlDatabaseGrantsOnly_LeavesTheUserAndItsPasswordAlone", () => {
    const script = sqlServerScript({ ...sql, platform: "AzureSqlDatabase", database: "orders", part: "grants" });

    expect(script).not.toContain("CREATE USER");
    expect(script).not.toContain("PASSWORD");
    expect(script).toContain("GRANT VIEW DATABASE STATE TO [veyra_monitor];");
  });

  it("sqlServerScript_NamesAndPasswordsThatWouldEndTheirQuotes_AreEscaped", () => {
    const script = sqlServerScript({ ...sql, login: "o'dd]name", password: "it's" });

    expect(script).toContain("WHERE name = N'o''dd]name')");
    expect(script).toContain("CREATE LOGIN [o'dd]]name] WITH PASSWORD = N'it''s';");
  });

  it("sqlServerScript_NoLoginYet_UsesTheUsualName", () => {
    expect(sqlServerScript({ ...sql, login: "  " })).toContain("CREATE LOGIN [veyra_monitor]");
  });
});

describe("postgresScript", () => {
  it("postgresScript_Role_CreatesItOrSetsItsPasswordAndGrantsPgMonitor", () => {
    const script = postgresScript({ role: "veyra_monitor", password: "S3cret-Pass" });

    expect(script).toContain("DO $veyra$");
    expect(script).toContain("IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'veyra_monitor') THEN");
    expect(script).toContain(`CREATE ROLE "veyra_monitor" LOGIN PASSWORD 'S3cret-Pass';`);
    expect(script).toContain(`ALTER ROLE "veyra_monitor" LOGIN PASSWORD 'S3cret-Pass';`);
    expect(script).toContain(`GRANT pg_monitor TO "veyra_monitor";`);
    expect(script).toContain("-- host  all  veyra_monitor  10.0.0.0/8  scram-sha-256");
  });

  it("postgresScript_GrantsOnly_LeavesTheRoleAndItsPasswordAlone", () => {
    const script = postgresScript({ role: "veyra_monitor", password: "", part: "grants" });

    expect(script).not.toContain("CREATE ROLE");
    expect(script).not.toContain("PASSWORD");
    expect(script).toContain(`GRANT pg_monitor TO "veyra_monitor";`);
  });

  it("postgresScript_QuotesThatWouldEndTheirStrings_AreDoubled", () => {
    const script = postgresScript({ role: "o\"dd'role", password: "it's" });

    expect(script).toContain("WHERE rolname = 'o\"dd''role'");
    expect(script).toContain(`CREATE ROLE "o""dd'role" LOGIN PASSWORD 'it''s';`);
  });
});
