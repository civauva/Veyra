import { describe, expect, it } from "vitest";

import type { AlertDelivery, AlertEvent } from "../api/types";
import {
  alertScene,
  alertStory,
  deliveryAt,
  deliveryNote,
  deliveryTag,
  eventTitle,
  formatDuration,
  headline,
  keepUnits,
  stateLine,
} from "./alertFormat";
import { openCritical, resolvedWarning } from "./testAlerts";

const sent: AlertDelivery = {
  channelId: "c1",
  channelName: "#ops-alerts",
  channelKind: "Webhook",
  state: "Sent",
  attempts: 1,
  lastAttemptAt: "2026-11-10T07:01:02Z",
  lastStatus: 204,
  lastError: null,
  nextAttemptAt: null,
  sentAt: "2026-11-10T07:01:02Z",
  skipReason: null,
  notice: null,
};

describe("formatDuration", () => {
  it("reads minutes, hours, and days", () => {
    expect(formatDuration(36 * 60_000)).toBe("36 min");
    expect(formatDuration(20_000)).toBe("1 min");
    expect(formatDuration(96 * 60_000)).toBe("1 h 36 min");
    expect(formatDuration(120 * 60_000)).toBe("2 h");
    expect(formatDuration((51 * 60 + 5) * 60_000)).toBe("2 d 3 h");
  });
});

describe("headline", () => {
  it("names the service and its error rate while open", () => {
    expect(headline(openCritical)).toBe("payments-gateway logs 21.6% errors");
  });

  it("says the service is back once resolved", () => {
    expect(headline(resolvedWarning)).toBe("orders-api is back to 0.4% errors");
  });
});

describe("stateLine", () => {
  it("says open, the severity, and for how long", () => {
    expect(stateLine(openCritical, new Date("2026-11-10T07:34:00Z"))).toBe("Open for 36 min · critical");
  });

  it("says resolved, the last severity, and how long it lasted", () => {
    expect(stateLine(resolvedWarning, new Date())).toBe("Resolved · was warning · lasted 14 min");
  });
});

describe("alertStory", () => {
  it("tells when each threshold was crossed and when it clears", () => {
    expect(alertStory(openCritical)).toBe(
      "The error rate in the production environment went above 1% at 06:58 and above 5% at 07:01. It eases to warning below 2.5% " +
        "and clears when it stays below 0.5% for 5 minutes.",
    );
  });

  it("tells when a resolved alert cleared", () => {
    expect(alertStory(resolvedWarning)).toBe("The error rate went above 1% at 03:10. It cleared at 03:24, below 0.5%.");
  });
});

describe("eventTitle", () => {
  it("names every change", () => {
    const change: AlertEvent = {
      kind: "Opened",
      severity: "Warning",
      value: 0.02,
      at: "2026-11-10T06:58:00Z",
      deliveries: [],
    };

    expect(eventTitle({ ...change, kind: "Opened", severity: "Warning" })).toBe("Opened as warning");
    expect(eventTitle({ ...change, kind: "Escalated", severity: "Critical" })).toBe("Rose to critical");
    expect(eventTitle({ ...change, kind: "Eased", severity: "Warning" })).toBe("Eased to warning");
    expect(eventTitle({ ...change, kind: "Resolved" })).toBe("Resolved");
  });
});

describe("deliveryTag and deliveryNote", () => {
  it("shows a delivered webhook with its status", () => {
    expect(deliveryTag(sent)).toEqual({ text: "delivered · 204", tone: "ok" });
  });

  it("shows a sent email without a status", () => {
    expect(deliveryTag({ ...sent, channelKind: "Email", lastStatus: null })).toEqual({ text: "sent", tone: "ok" });
  });

  it("shows a message waiting for its first try as queued", () => {
    expect(deliveryTag({ ...sent, state: "Pending", attempts: 0, sentAt: null })).toEqual({
      text: "queued",
      tone: "wait",
    });
  });

  it("shows a failing message with its next try", () => {
    const retrying: AlertDelivery = {
      ...sent,
      state: "Pending",
      attempts: 3,
      lastError: "Timed out after 10 s",
      nextAttemptAt: "2026-11-10T07:12:00Z",
      sentAt: null,
    };

    expect(deliveryTag(retrying)).toEqual({ text: "retrying", tone: "bad" });
    expect(deliveryNote(retrying)).toBe("Try 3 failed: Timed out after 10 s. Next try 07:12.");
  });

  it("shows a message given up on", () => {
    const failed: AlertDelivery = { ...sent, state: "Failed", attempts: 6, lastError: "HTTP 502", sentAt: null };

    expect(deliveryTag(failed)).toEqual({ text: "failed", tone: "bad" });
    expect(deliveryNote(failed)).toBe("Gave up after 6 tries: HTTP 502.");
  });

  it("shows a skipped message with its reason, in a neutral tone and never as a failure (ADR 0064)", () => {
    const skipped: AlertDelivery = {
      ...sent,
      state: "Skipped",
      attempts: 0,
      lastAttemptAt: null,
      lastStatus: null,
      nextAttemptAt: "2026-11-10T07:03:02Z",
      sentAt: null,
      skipReason: "resolved within the wait",
    };

    expect(deliveryTag(skipped)).toEqual({ text: "not sent", tone: "skip" });
    expect(deliveryNote(skipped)).toBe("Not sent: resolved within the wait.");
    expect(deliveryNote({ ...skipped, skipReason: null })).toBe("Not sent: nothing needed it any more.");
  });

  it("shows a message waiting out its channel's wait with the time it is due", () => {
    const waiting: AlertDelivery = {
      ...sent,
      state: "Pending",
      attempts: 0,
      lastAttemptAt: null,
      lastStatus: null,
      nextAttemptAt: "2026-11-10T07:03:02Z",
      sentAt: null,
    };

    expect(deliveryTag(waiting)).toEqual({ text: "due 07:03", tone: "wait" });
    expect(deliveryNote(waiting)).toBeNull();
  });

  it("dates a message by when it went, when it was last tried, or when it is due", () => {
    expect(deliveryAt(sent, "2026-11-10T07:00:00Z")).toBe("2026-11-10T07:01:02Z");
    expect(
      deliveryAt(
        {
          ...sent,
          state: "Pending",
          attempts: 0,
          lastAttemptAt: null,
          sentAt: null,
          nextAttemptAt: "2026-11-10T07:03:02Z",
        },
        "2026-11-10T07:00:00Z",
      ),
    ).toBe("2026-11-10T07:03:02Z");
    expect(
      deliveryAt(
        { ...sent, state: "Skipped", attempts: 0, lastAttemptAt: null, sentAt: null, nextAttemptAt: null },
        "2026-11-10T07:00:00Z",
      ),
    ).toBe("2026-11-10T07:00:00Z");
  });
});

describe("alertScene", () => {
  it("paints a storm for an open critical, showers for a warning, and clear skies once resolved", () => {
    expect(alertScene(openCritical)).toBe("storm");
    expect(alertScene({ ...openCritical, severity: "Warning" })).toBe("showers");
    expect(alertScene(resolvedWarning)).toBe("clear");
  });
});

describe("a failed job (ADR 0059)", () => {
  const failed = {
    ...openCritical,
    rule: "job-failed" as const,
    severity: "Warning" as const,
    worst: "Warning" as const,
    block: {
      kind: "service" as const,
      name: "CustomerSync",
      part: "Nightly sync",
      id: "service:production/CustomerSync",
    },
    value: 1,
    peak: 1,
    threshold: 1,
    adviceThreshold: null,
    warningThreshold: 1,
    criticalThreshold: null,
    clearThreshold: 1,
    windowSeconds: 86_400,
  };

  it("tells which run failed and what clears it", () => {
    expect(headline(failed)).toBe("CustomerSync: job Nightly sync failed");
    expect(alertStory(failed)).toBe(
      "The latest finished run of job Nightly sync in the production environment failed. A later run that succeeds clears it.",
    );
  });

  it("says the job succeeded again once resolved", () => {
    const resolved = { ...failed, value: 0, resolvedAt: "2026-11-10T07:30:00Z" };

    expect(headline(resolved)).toBe("CustomerSync: job Nightly sync succeeded again");
    expect(alertStory(resolved)).toMatch(
      /^The latest finished run of job Nightly sync .*failed\. A later run succeeded at /,
    );
  });

  it("says the job had no run in 30 days when it closed with its failure", () => {
    const gone = { ...failed, value: 1, resolvedAt: "2026-12-10T07:30:00Z" };

    expect(headline(gone)).toBe("CustomerSync: job Nightly sync had no run in 30 days");
    expect(alertStory(gone)).toMatch(
      /^The latest finished run of job Nightly sync .*failed\. The job had no run in 30 days, so the alert closed (at|on) /,
    );
  });
});

describe("keepUnits", () => {
  it("keepUnits_Duration_JoinsNumbersToTheirUnitsWithoutBreaks", () => {
    expect(keepUnits("no log backup for 1 d 23 h")).toBe("no log backup for 1 d 23 h");
    expect(keepUnits("Disk D: at 91 % and 4.2 GB free")).toBe("Disk D: at 91 % and 4.2 GB free");
  });

  it("keepUnits_Words_LeavesOrdinarySpacesAlone", () => {
    expect(keepUnits("checkout had 3 errors in 5 min")).toBe("checkout had 3 errors in 5 min");
  });
});
