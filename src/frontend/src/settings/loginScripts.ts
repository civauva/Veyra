import type { SqlServerAuthentication, SqlServerPlatform } from "../api/types";

/*
 * The scripts that make the login Veyra's agent signs in with (VEY-129), for every kind of database and every path:
 * adding a server in either look, and editing one. Each runs again without failing, so a person who retries after a
 * typo does not meet "login already exists"; run with a password, it gives an existing login that password.
 */

/** The whole script, or the grants alone for a login that exists, its stored password unknown to the page. */
export type ScriptPart = "everything" | "grants";

/** What a SQL Server script is made from: the form's values. */
export interface SqlServerScriptRequest {
  /** The kind of SQL Server; an Azure SQL Database gets a contained user in its database. */
  platform: SqlServerPlatform;
  /** How the agent signs in: a SQL login with a password, or a Windows login without one. */
  authentication: SqlServerAuthentication;
  /** The login, the domain login, or the agent's service account (DOMAIN\MACHINE$), as entered. */
  login: string;
  /** The password, as entered; unused for a Windows login and for the grants alone. */
  password: string;
  /** The database an Azure SQL Database is read in. */
  database?: string;
  /** The whole script, the default, or the grants alone. */
  part?: ScriptPart;
}

/** What a PostgreSQL script is made from: the form's values. */
export interface PostgresScriptRequest {
  /** The role, as entered. */
  role: string;
  /** Its password, as entered; unused for the grants alone. */
  password: string;
  /** The whole script, the default, or the grants alone. */
  part?: ScriptPart;
}

/** A name inside N'...'. */
function literal(text: string): string {
  return text.replaceAll("'", "''");
}

/** A name inside [...]. */
function bracketed(text: string): string {
  return `[${text.replaceAll("]", "]]")}]`;
}

/**
 * The T-SQL that makes the login with exactly the grants of docs/integrations/sqlserver.md, step 1, or brings an
 * existing one up to date. Only an administrator can run it, so the page shows it ready to paste into SQL Server
 * Management Studio.
 *
 * @param request - The kind, the sign-in, the login and password as entered, and which part.
 * @returns The script.
 */
export function sqlServerScript(request: SqlServerScriptRequest): string {
  const login = request.login.trim() || "veyra_monitor";
  const name = bracketed(login);
  const where = `N'${literal(login)}'`;
  const secret = `N'${literal(request.password)}'`;
  const grantsOnly = request.part === "grants";

  if (request.platform === "AzureSqlDatabase") {
    // Azure SQL Database cannot switch databases, so there is no USE: the script runs in the database itself.
    return [
      `-- Run this in the database ${request.database?.trim() || "Veyra reads"}, connected as its administrator.`,
      grantsOnly
        ? "-- It gives the existing user every grant Veyra reads with, and can run again."
        : "-- It can run again: an existing user keeps its grants and takes this password.",
      ...(grantsOnly
        ? []
        : [
            `IF NOT EXISTS (SELECT 1 FROM sys.database_principals WHERE name = ${where})`,
            `  CREATE USER ${name} WITH PASSWORD = ${secret};`,
            "ELSE",
            `  ALTER USER ${name} WITH PASSWORD = ${secret};`,
          ]),
      `GRANT VIEW DATABASE STATE TO ${name};`,
      `GRANT VIEW DEFINITION TO ${name};`,
      "GO",
      "",
      "-- Azure SQL Database records no deadlocks unless asked.",
      "IF NOT EXISTS (SELECT 1 FROM sys.database_event_sessions WHERE name = N'veyra_deadlocks')",
      "  CREATE EVENT SESSION [veyra_deadlocks] ON DATABASE ADD EVENT sqlserver.xml_deadlock_report " +
        "ADD TARGET package0.ring_buffer (SET max_memory = 4096) WITH (STARTUP_STATE = ON);",
      "IF NOT EXISTS (SELECT 1 FROM sys.dm_xe_database_sessions WHERE name = N'veyra_deadlocks')",
      "  ALTER EVENT SESSION [veyra_deadlocks] ON DATABASE STATE = START;",
      "GO",
    ].join("\n");
  }

  const windows = request.authentication !== "sql";
  const create = windows
    ? [
        `IF NOT EXISTS (SELECT 1 FROM sys.server_principals WHERE name = ${where})`,
        `  CREATE LOGIN ${name} FROM WINDOWS;`,
      ]
    : [
        `IF NOT EXISTS (SELECT 1 FROM sys.server_principals WHERE name = ${where})`,
        `  CREATE LOGIN ${name} WITH PASSWORD = ${secret};`,
        "ELSE",
        `  ALTER LOGIN ${name} WITH PASSWORD = ${secret};`,
      ];

  return [
    "-- Run this once in SQL Server Management Studio, connected as an administrator.",
    grantsOnly
      ? "-- It gives the existing login every grant Veyra reads with, and can run again."
      : windows
        ? "-- It can run again: an existing login keeps its grants."
        : "-- It can run again: an existing login keeps its grants and takes this password.",
    "USE master;",
    ...(grantsOnly ? [] : create),
    `GRANT VIEW SERVER STATE TO ${name};`,
    `GRANT VIEW ANY DEFINITION TO ${name};`,
    // Query Store, file space, and index names are read in each database (ADR 0020).
    `GRANT CONNECT ANY DATABASE TO ${name};`,
    "GO",
    "",
    // Errors 825 and 833 warn of failing disks before a page is lost, but SQL Server records them only in its error log
    // (VEY-249): a small session of Veyra's own keeps them in memory for the agent to read. It runs on, and after a
    // restart; Veyra changes nothing on the server by itself.
    "-- The error watch: errors 825 and 833 about the disks, which SQL Server writes only to its error log.",
    "IF NOT EXISTS (SELECT 1 FROM sys.server_event_sessions WHERE name = N'veyra_errors')",
    "  CREATE EVENT SESSION [veyra_errors] ON SERVER ADD EVENT sqlserver.error_reported " +
      "(WHERE ([error_number] = (825) OR [error_number] = (833))) " +
      "ADD TARGET package0.ring_buffer (SET max_memory = 1024) WITH (STARTUP_STATE = ON);",
    "IF NOT EXISTS (SELECT 1 FROM sys.dm_xe_sessions WHERE name = N'veyra_errors')",
    "  ALTER EVENT SESSION [veyra_errors] ON SERVER STATE = START;",
    "GO",
    "",
    "USE msdb;",
    `IF NOT EXISTS (SELECT 1 FROM sys.database_principals WHERE name = ${where})`,
    `  CREATE USER ${name} FOR LOGIN ${name};`,
    `GRANT SELECT ON dbo.backupset TO ${name};`,
    `GRANT SELECT ON dbo.sysjobs TO ${name};`,
    `GRANT SELECT ON dbo.sysjobhistory TO ${name};`,
    `GRANT EXECUTE ON dbo.agent_datetime TO ${name};`,
    `GRANT SELECT ON dbo.backupmediafamily TO ${name};`,
    `GRANT SELECT ON dbo.sysjobsteps TO ${name};`,
    `GRANT SELECT ON dbo.sysjobactivity TO ${name};`,
    `GRANT SELECT ON dbo.sysjobschedules TO ${name};`,
    `GRANT SELECT ON dbo.sysschedules TO ${name};`,
    `GRANT SELECT ON dbo.suspect_pages TO ${name};`,
    `GRANT SELECT ON dbo.log_shipping_monitor_primary TO ${name};`,
    `GRANT SELECT ON dbo.log_shipping_monitor_secondary TO ${name};`,
    "GO",
  ].join("\n");
}

/**
 * The SQL that makes the PostgreSQL role Veyra signs in as (docs/integrations/postgres.md), or brings an existing one up
 * to date: a login with a password, and pg_monitor, which reads every session's state and the server's statistics
 * without reading any table's data. Only a superuser can run it; pg_hba.conf must let the agent in too.
 *
 * @param request - The role and password as entered, and which part.
 * @returns The script, with the pg_hba.conf line as a comment.
 */
export function postgresScript(request: PostgresScriptRequest): string {
  const role = request.role.trim() || "veyra_monitor";
  const name = `"${role.replaceAll('"', '""')}"`;
  const secret = `'${literal(request.password)}'`;
  const grantsOnly = request.part === "grants";

  return [
    "-- Run this as a superuser, for example in psql connected to the postgres database.",
    grantsOnly
      ? "-- It gives the existing role the grant Veyra reads with, and can run again."
      : "-- It can run again: an existing role keeps its grant and takes this password.",
    // A tagged dollar quote, so a password holding $$ cannot end the block.
    ...(grantsOnly
      ? []
      : [
          "DO $veyra$",
          "BEGIN",
          `  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = '${literal(role)}') THEN`,
          `    CREATE ROLE ${name} LOGIN PASSWORD ${secret};`,
          "  ELSE",
          `    ALTER ROLE ${name} LOGIN PASSWORD ${secret};`,
          "  END IF;",
          "END",
          "$veyra$;",
        ]),
    `GRANT pg_monitor TO ${name};`,
    "",
    "-- pg_hba.conf must let the agent sign in with a password, with a line such as this one and the agent's own",
    "-- address, then SELECT pg_reload_conf(); to apply it.",
    `-- host  all  ${role}  10.0.0.0/8  scram-sha-256`,
  ].join("\n");
}
