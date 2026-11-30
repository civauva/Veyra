import type { IssueDetails, IssueItem } from "../api/types";

/** The PSP timeout of payments-gateway: open, regressed in 2.4.1 after it was resolved in 2.4.0 (VEY-98). */
export const pspIssue: IssueItem = {
  id: 42,
  environment: "production",
  service: "payments-gateway",
  type: "System.TimeoutException",
  function: "PspClient.Authorize",
  message: "The PSP did not answer within <n> ms",
  state: "Open",
  count: 128,
  occurrences: 1_480,
  users: 37,
  trend: [0, 2, 5, 1, 0, 0, 8, 20, 14, 9, 30, 39],
  firstSeen: "2026-11-02T08:12:00.000Z",
  lastSeen: "2026-11-09T07:34:12.000Z",
  firstVersion: "2.3.0",
  lastVersion: "2.4.1",
  newInRelease: false,
  stateChangedAt: "2026-11-08T10:00:00.000Z",
  stateChangedBy: "Ana Admin",
  resolvedVersion: "2.4.0",
  regressedAt: "2026-11-09T06:00:00.000Z",
  regressedVersion: "2.4.1",
};

/** A new issue of the latest release of checkout-web. */
export const cartIssue: IssueItem = {
  ...pspIssue,
  id: 43,
  service: "checkout-web",
  type: "System.NullReferenceException",
  function: "CartController.Get",
  message: "Object reference not set to an instance of an object.",
  count: 12,
  occurrences: 12,
  users: 4,
  trend: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 4, 8],
  firstSeen: "2026-11-09T06:40:00.000Z",
  firstVersion: "5.1.0",
  lastVersion: "5.1.0",
  newInRelease: true,
  stateChangedAt: null,
  stateChangedBy: null,
  resolvedVersion: null,
  regressedAt: null,
  regressedVersion: null,
};

/** The PSP issue's page. */
export const pspIssueDetails: IssueDetails = {
  issue: pspIssue,
  routes: [
    { route: "/checkout/confirm", count: 1_200, lastSeen: "2026-11-09T07:34:12.000Z" },
    { route: "/refunds", count: 280, lastSeen: "2026-11-09T05:10:00.000Z" },
  ],
  query: [
    "service:payments-gateway",
    "env:production",
    "exception.type:System.TimeoutException",
    "code.function.name:PspClient.Authorize",
  ].join(" "),
};
