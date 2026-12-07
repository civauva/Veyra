import type { LineInsight, LogEntry } from "../api/types";
import { checkoutTrace } from "../traces/testTraces";

/**
 * A deadlock victim's line (ADR 0062), as a SQL Server client writes it in German: a job step failed with SQL
 * Server's error 1205, naming its session. It belongs to the checkout trace, so its request can be drawn.
 */
export const deadlockLine: LogEntry = {
  id: 5_001,
  timestamp: "2026-11-09T07:34:20.236Z",
  observedTimestamp: "2026-11-09T07:34:20.236Z",
  severity: "Error",
  severityText: "Error",
  body:
    "Controlling board data failed (Uid: 6804be4d-91bd-449e-9075-66430fe5db2a). Error: " +
    "ControllingBoardImportJobStep FAILED: SqlException: Die Transaktion (Prozess-ID 55) befand sich auf Sperre " +
    "Ressourcen aufgrund eines anderen Prozesses in einer Deadlocksituation und wurde als Deadlockopfer ausgewählt. " +
    "Führen Sie die Transaktion erneut aus.",
  serviceName: "vpower2-api",
  environment: "production",
  traceId: checkoutTrace.traceId,
  spanId: "00f067aa0ba902b7",
  attributes: {
    "exception.type": "Microsoft.Data.SqlClient.SqlException",
    "code.function": "VPower2.Jobs.ControllingBoardImportJobStep.RunAsync",
    "url.path": "/api/boards/import",
    "board.uid": "6804be4d-91bd-449e-9075-66430fe5db2a",
  },
  resourceAttributes: { "service.name": "vpower2-api", "service.version": "2.3.1", "host.name": "app-01" },
  hostName: "app-01",
};

/** The hour of {@link deadlockLine}, from which its history counts back. */
const lineHour = Date.parse("2026-11-09T07:00:00Z");

/** How many came in each of the 24 hours up to the line's: quiet, then rising since the morning's release. */
const hourCounts = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 2, 2, 4, 5];

/** How many came on each of the last 14 days: none until the release four days ago. */
const dayCounts = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 3, 6, 9, 14];

/** What the server knows of {@link deadlockLine}: the deadlock it lost, and the lines like it since 2.3.1. */
export const deadlockInsight: LineInsight = {
  diagnosis: {
    id: "sqlserver-deadlock-victim",
    headline: "SQL Server chose this request as a deadlock victim.",
    meaning:
      "Session 55 and another session each held a lock the other needed. SQL Server ended the cheaper of the two " +
      "and rolled its transaction back, so nothing it wrote was kept.",
    fix: [
      "Retry the transaction when it fails with error 1205; the second attempt usually succeeds.",
      "Take the tables in the same order in every transaction that writes them, and keep transactions short.",
      "Read the deadlock's graph to see the other side and the resources both wanted.",
    ],
    session: 55,
    deadlock: {
      engine: "microsoft.sql_server",
      server: "VPOWER-SQL",
      deadlock: {
        key: "d1",
        at: "2026-11-09T07:34:21Z",
        summary: "VPower2.Worker and vpower2-api wanted each other's locks on VPower.dbo.Board · PK_Board.",
        processes: [
          {
            id: "p55",
            session: 55,
            program: "vpower2-api",
            host: "app-01",
            login: "vpower",
            database: "VPower",
            victim: true,
            waits: "U on KEY: 7:1 (aa)",
            name: "Update of BoardImport by Id",
            text: "UPDATE BoardImport SET State = 2 WHERE Id = @id",
          },
          {
            id: "p72",
            session: 72,
            program: "VPower2.Worker",
            host: "app-02",
            login: "vpower",
            database: "VPower",
            victim: false,
            waits: "X on KEY: 7:2 (bb)",
            name: "Update of Board by Id",
            text: "UPDATE Board SET Total = @total WHERE Id = @id",
          },
        ],
        resources: [
          { kind: "key", target: "VPower.dbo.Board · PK_Board", holders: ["p55 (X)"], waiters: ["p72 (U)"] },
          {
            kind: "key",
            target: "VPower.dbo.BoardImport · PK_BoardImport",
            holders: ["p72 (X)"],
            waiters: ["p55 (U)"],
          },
        ],
      },
    },
  },
  history: {
    query: 'service:vpower2-api env:production "Controlling board data failed (Uid:"',
    hours: hourCounts.map((count, index) => ({
      at: new Date(lineHour - (23 - index) * 3_600_000).toISOString(),
      count,
    })),
    days: dayCounts.map((count, index) => ({
      at: new Date(Date.parse("2026-11-09T00:00:00Z") - (13 - index) * 86_400_000).toISOString(),
      count,
    })),
    firstSeen: "2026-11-06T09:12:00Z",
    firstVersion: "2.3.1",
    version: "2.3.1",
  },
};
