import type { RouteId } from "./routes";

/**
 * The routes whose page has no Assistant entry yet (ADR 0070). A test fails when a route has neither an entry nor a
 * place here, and when a route here has an entry: the list may only shrink. The busiest pages come first.
 */
export const entriesToDo: readonly RouteId[] = [
  "alerts",
  "incidents",
  "logs",
  "traces",
  "trace",
  "metrics",
  "inventory",
  "services",
  "containers",
  "container",
  "hosts",
  "databases",
  "jobs",
  "job",
  "uptime",
  "uptime-check",
  "query",
  "service-route",
  "incident",
  "issues",
  "issue",
  "advice",
  "alert",
  "rule",
  "log-rule",
  "integrations",
  "integration-new",
  "integration",
  "keys",
  "users",
  "team",
  "person",
  "audit",
  "notifications",
  "settings",
  "account",
];
