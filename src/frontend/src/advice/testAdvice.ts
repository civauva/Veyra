import type { AdviceList, AdviceRow, AdviceThing } from "../api/types";

/** Tuning advice on sql-01: a merged index that serves four slow statements, with its script (ADR 0044, 0067). */
export const indexAdvice: AdviceRow = {
  id: "Tuning:3f2a",
  source: "Tuning",
  thing: "database::microsoft.sql_server sql-01",
  kind: "database",
  environment: "",
  name: "microsoft.sql_server sql-01",
  part: "ShopDb",
  title: "An index on Orders (CustomerId, CreatedAt)",
  why: "It would serve 4 slow statements, 38% of the server's statement time.",
  fix: "Create the merged index.",
  script: "CREATE INDEX IX_Orders_CustomerId_CreatedAt ON dbo.Orders (CustomerId, CreatedAt);",
  severity: "Advice",
  impact: 0.38,
  since: "2026-12-03T06:10:00Z",
  cameBackAt: null,
  link: "/databases/microsoft.sql_server/sql-01/queries/0xABC",
};

/** An N+1 finding of orders-api's order route (ADR 0039). */
export const nPlusOneAdvice: AdviceRow = {
  id: "NPlusOne:17",
  source: "NPlusOne",
  thing: "service:production:orders-api",
  kind: "service",
  environment: "production",
  name: "orders-api",
  part: "GET /orders/{id}",
  title: "GET /orders/{id} runs SELECT … FROM OrderLines 24 times per request",
  why: "Each order line is read on its own, so a request waits for 24 round trips to the database.",
  fix: "Load the lines with the order in one query (Include / JOIN).",
  script: null,
  severity: "Advice",
  impact: null,
  since: "2026-12-01T09:00:00Z",
  cameBackAt: "2026-12-06T12:30:00Z",
  link: "/services/orders-api/routes/GET%20%2Forders%2F%7Bid%7D",
};

/** A SQL Server finding of sql-01 the source calls a warning: max server memory is not set (ADR 0020). */
export const memoryFinding: AdviceRow = {
  id: "SqlServer:max-memory",
  source: "SqlServer",
  thing: "database::microsoft.sql_server sql-01",
  kind: "database",
  environment: "",
  name: "microsoft.sql_server sql-01",
  part: null,
  title: "Max server memory is not set",
  why: "SQL Server may take the host's memory from the operating system.",
  fix: "Set max server memory to about 80% of the RAM.",
  script: "EXEC sp_configure 'max server memory (MB)', 26214; RECONFIGURE;",
  severity: "Warning",
  impact: null,
  since: "2026-11-28T08:00:00Z",
  cameBackAt: null,
  link: "/databases/microsoft.sql_server/sql-01/server",
};

/** An Advice-level alert on web-01: a disk that fills in 11 days (ADR 0061). */
export const diskAdvice: AdviceRow = {
  id: "Alert:a-311",
  source: "Alert",
  thing: "host::web-01",
  kind: "host",
  environment: "",
  name: "web-01",
  part: "/var/log",
  title: "Disk /var/log is full in 11 days at the last day's pace",
  why: "The disk grew 4 GB in the last day; at that pace it is full in 11 days.",
  fix: "Rotate or ship the logs; it becomes a warning at 3 days.",
  script: null,
  severity: "Advice",
  impact: null,
  since: "2026-12-07T06:10:00Z",
  cameBackAt: null,
  link: "/alerts/a-311",
};

/** The things with advice, the most first. */
export const adviceThings: AdviceThing[] = [
  { thing: indexAdvice.thing, kind: "database", environment: "", name: indexAdvice.name, count: 2 },
  { thing: nPlusOneAdvice.thing, kind: "service", environment: "production", name: "orders-api", count: 1 },
  { thing: diskAdvice.thing, kind: "host", environment: "", name: "web-01", count: 1 },
];

/** The whole list, the worst and most helpful first, as the server orders it. */
export const adviceList: AdviceList = {
  rows: [memoryFinding, indexAdvice, nPlusOneAdvice, diskAdvice],
  things: adviceThings,
  total: 4,
  nextCursor: null,
};
