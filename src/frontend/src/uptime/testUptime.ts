import type { CheckOutage, CheckResultPage, UptimeCheck, UptimeCheckDetail, UptimeCheckList } from "../api/types";

/*
 * Uptime checks as the server answers them, shared by the component tests and the end-to-end mocks (ADR 0049): a shop
 * that is down, a database port and a Windows service that are up, a name still waiting, and a paused ping.
 */

/** When the fixtures were read. */
export const uptimeNow = "2026-12-01T12:00:00Z";

/** A check with every field, to change with spread. */
function check(fields: Partial<UptimeCheck> & Pick<UptimeCheck, "id" | "name" | "kind" | "target">): UptimeCheck {
  return {
    blockId: `check:production/${fields.name}`,
    environment: "production",
    service: null,
    expectStatus: fields.kind === "http" ? "200-399" : null,
    keyword: null,
    expectAddress: null,
    intervalSeconds: 60,
    timeoutSeconds: 10,
    failuresToDown: 2,
    enabled: true,
    onMap: false,
    watches: null,
    state: "up",
    since: "2026-11-28T09:00:00Z",
    failures: 0,
    lastRunAt: "2026-12-01T11:59:30Z",
    lastMs: 84,
    lastDetail: null,
    certificateExpiresAt: null,
    uptime: 1,
    createdAt: "2026-11-01T08:00:00Z",
    createdBy: "Ana Kovač",
    updatedAt: "2026-11-20T08:00:00Z",
    updatedBy: "Ana Kovač",
    ...fields,
  };
}

/** The shop's health page, down for 12 minutes, watching the shop-web service. */
export const shopCheck = check({
  id: "0195a000-0000-7000-8000-000000000001",
  name: "Shop",
  kind: "http",
  target: "https://shop.example.com/health",
  state: "down",
  since: "2026-12-01T11:48:00Z",
  failures: 14,
  lastMs: null,
  lastDetail: "Status 503, expected 200-399",
  certificateExpiresAt: "2026-12-11T00:00:00Z",
  uptime: 0.9917,
  watches: { kind: "service", name: "shop-web" },
});

/** The orders database's port. */
export const databaseCheck = check({
  id: "0195a000-0000-7000-8000-000000000002",
  name: "Orders database",
  kind: "tcp",
  target: "db-01:5432",
  lastMs: 3,
});

/** The print spooler on a Windows host. */
export const spoolerCheck = check({
  id: "0195a000-0000-7000-8000-000000000003",
  name: "Print spooler",
  kind: "windows-service",
  target: "win-01",
  service: "Spooler",
  failuresToDown: 1,
  lastMs: null,
  lastDetail: "The service is running.",
  watches: { kind: "host", name: "win-01" },
});

/** A name that has not been resolved yet. */
export const dnsCheck = check({
  id: "0195a000-0000-7000-8000-000000000004",
  name: "Mail name",
  kind: "dns",
  target: "mail.example.com",
  state: "waiting",
  since: null,
  lastRunAt: null,
  lastMs: null,
  uptime: null,
});

/** A ping that is switched off. */
export const pingCheck = check({
  id: "0195a000-0000-7000-8000-000000000005",
  name: "Gateway",
  kind: "ping",
  target: "10.0.0.1",
  enabled: false,
  state: "paused",
  since: "2026-11-30T16:00:00Z",
  lastMs: 1,
});

/** Every check, down first, as the server orders them. */
export const uptimeChecks: UptimeCheck[] = [shopCheck, dnsCheck, databaseCheck, spoolerCheck, pingCheck];

/** The list answer for every check. */
export const uptimeList: UptimeCheckList = { checks: uptimeChecks, up: 2, down: 1, waiting: 1, paused: 1 };

/** The shop's page over the last day: an hour of steps, the last failed. */
export const shopDetail: UptimeCheckDetail = {
  check: shopCheck,
  stepSeconds: 360,
  responseTimes: Array.from({ length: 24 }, (_, index) => ({
    at: new Date(Date.parse("2026-12-01T09:36:00Z") + index * 360_000).toISOString(),
    ms: index >= 22 ? null : 80 + ((index * 37) % 60),
    runs: 6,
    failed: index >= 22 ? 6 : 0,
  })),
  outages: 2,
};

/** The shop's outages over the last day, newest first. */
export const shopOutages: CheckOutage[] = [
  { startedAt: "2026-12-01T11:48:00Z", endedAt: null, seconds: 720, detail: "Status 503, expected 200-399" },
  {
    startedAt: "2026-12-01T03:10:00Z",
    endedAt: "2026-12-01T03:12:00Z",
    seconds: 120,
    detail: "No answer within 10 s.",
  },
];

/** The shop's newest runs. */
export const shopResults: CheckResultPage = {
  results: [
    { at: "2026-12-01T11:59:30Z", ok: false, ms: null, detail: "Status 503, expected 200-399" },
    { at: "2026-12-01T11:58:30Z", ok: false, ms: null, detail: "Status 503, expected 200-399" },
    { at: "2026-12-01T11:47:30Z", ok: true, ms: 91, detail: "Status 200" },
  ],
  next: null,
};
