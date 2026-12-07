import type { LogEventTypes } from "../api/types";

/** The orders' template, as the records of the tests carry it. */
export const orderTemplate = "Order {OrderId} created for customer {CustomerId}";

/** Its event type, as the server writes it. */
export const orderType = "5f1c2a9be03d4471";

/** A day of hourly counts that sways around a level. */
function trend(level: number, from = 0): number[] {
  return Array.from({ length: 24 }, (_, hour) =>
    hour < from ? 0 : Math.round(level * (0.6 + 0.4 * Math.sin((hour / 24) * Math.PI * 2))),
  );
}

/** Three event types over a day, newest first: one first seen in the range. */
export const dayOfEventTypes: LogEventTypes = {
  items: [
    {
      type: "a07e33d1c9b2f018",
      template: "Payment declined by PSP: {Reason} after {Elapsed} ms",
      firstSeen: "2026-12-03T07:12:00Z",
      lastSeen: "2026-12-03T09:58:00Z",
      new: true,
      records: 412,
      buckets: trend(60, 21),
    },
    {
      type: orderType,
      template: orderTemplate,
      firstSeen: "2026-10-01T08:00:00Z",
      lastSeen: "2026-12-03T09:59:00Z",
      new: false,
      records: 18_240,
      buckets: trend(1_000),
    },
    {
      type: "0c4d9e7a1b2f3e55",
      template: "Request {Method} {Path} finished with {StatusCode} in {Elapsed:0.0} ms",
      firstSeen: "2026-09-14T11:00:00Z",
      lastSeen: "2026-12-03T09:59:00Z",
      new: false,
      records: 96_005,
      buckets: trend(5_000),
    },
  ],
  more: true,
  since: "2026-09-14T11:00:00Z",
  bucketSeconds: 3600,
  bucketStarts: Array.from({ length: 24 }, (_, hour) =>
    new Date(Date.UTC(2026, 11, 2, 10 + hour)).toISOString().replace(".000", ""),
  ),
};
