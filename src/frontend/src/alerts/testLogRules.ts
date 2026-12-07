import type { LogRule, LogWindows } from "../api/types";

/*
 * Rules on log queries for tests and the e2e run (ADR 0060 section 5): a critical rule on failing billing charges
 * whose alert is open, and a heartbeat on a nightly import whose query no longer parses.
 */

/** A critical rule on failing charges of billing, its alert open. */
export const billingRule: LogRule = {
  id: "0b6a2c1e-8f1d-4c3a-9a77-2d5d7f8e9a10",
  rule: "log:0b6a2c1e-8f1d-4c3a-9a77-2d5d7f8e9a10",
  name: "Billing charges failing",
  query: 'service:billing AND level>=error AND "Charge for"',
  environment: "production",
  subjectKind: "service",
  subjectName: "billing",
  windowMinutes: 5,
  comparison: "above",
  threshold: 5,
  severity: "critical",
  meaning: "Customers cannot pay: charges are being declined or failing.",
  fix: "Open the lines and check the card provider's status page.",
  enabled: true,
  channels: [],
  version: 1,
  versionSince: "2026-12-01T08:00:00Z",
  broken: null,
  open: "Critical",
  createdAt: "2026-12-01T08:00:00Z",
  createdBy: "Ana Admin",
  updatedAt: "2026-12-01T08:00:00Z",
  updatedBy: "Ana Admin",
};

/** A heartbeat that warns when the nightly import goes quiet; its query no longer parses. */
export const importerRule: LogRule = {
  ...billingRule,
  id: "7c1d2e3f-0000-4000-8000-000000000001",
  rule: "log:7c1d2e3f-0000-4000-8000-000000000001",
  name: "Nightly import silent",
  query: 'service:importer "Import finished"',
  subjectName: "importer",
  comparison: "below",
  threshold: 1,
  windowMinutes: 60,
  severity: "warning",
  meaning: "The nightly import did not finish, so yesterday's orders are missing from reports.",
  fix: "Open the importer's lines of the night and rerun the import.",
  open: null,
  broken: "At 9: a term is missing.",
};

/** A day of 5-minute windows of the billing rule's query, three of which pass in one run. */
export const billingWindows: LogWindows = {
  windowSeconds: 300,
  from: "2026-12-06T10:00:00Z",
  to: "2026-12-07T10:00:00Z",
  windows: Array.from({ length: 288 }, (_, index) => ({
    start: new Date(Date.parse("2026-12-06T10:00:00Z") + index * 300_000).toISOString(),
    lines: index >= 100 && index < 103 ? 12 : index % 7 === 0 ? 2 : 1,
    passes: index >= 100 && index < 103,
  })),
  lines: 340,
  passing: 3,
  firings: 1,
};
