import { describe, expect, it } from "vitest";

import { activitySummary, remindWords, samplePayload, sendSummary, toggledInput, waitWords } from "./channelFormat";
import { onCall, opsAlerts } from "./testChannels";

describe("sendSummary", () => {
  it("says how a channel set to per incident is told, with its waits and reminders", () => {
    expect(sendSummary({ ...onCall, sendWarning: true })).toBe(
      "Per incident · Critical after 2 min · Warning after 5 min · reminds every 4 h",
    );
  });

  it("leaves out a level the channel does not take, and says when it never reminds", () => {
    expect(sendSummary({ ...onCall, remindHours: 0 })).toBe("Per incident · Critical after 2 min · no reminders");
  });

  it("says a channel set to every alert sends at once, without reminders", () => {
    expect(sendSummary(opsAlerts)).toBe("Every alert · Critical at once · Warning at once");
  });
});

describe("activitySummary", () => {
  it("counts skipped messages apart from sent and failed ones", () => {
    expect(activitySummary(onCall)).toBe("14 days · 6 sent, 0 failed, 3 skipped");
  });

  it("leaves skipped out when none were", () => {
    expect(activitySummary(opsAlerts)).toBe("14 days · 23 sent, 0 failed");
  });
});

describe("waitWords and remindWords", () => {
  it("name each choice", () => {
    expect([0, 2, 5, 15].map((minutes) => waitWords(minutes as 0 | 2 | 5 | 15))).toEqual([
      "Now",
      "2 min",
      "5 min",
      "15 min",
    ]);
    expect([0, 1, 4, 12, 24].map((hours) => remindWords(hours as 0 | 1 | 4 | 12 | 24))).toEqual([
      "Never",
      "1 h",
      "4 h",
      "12 h",
      "24 h",
    ]);
  });
});

describe("toggledInput", () => {
  it("keeps how the channel is told when it is switched", () => {
    expect(toggledInput(onCall, false)).toMatchObject({
      enabled: false,
      send: "Incident",
      waitCriticalMinutes: 2,
      waitWarningMinutes: 5,
      remindHours: 4,
    });
  });
});

describe("samplePayload", () => {
  it("shows an incident document to a channel set to per incident, and an alert document otherwise", () => {
    const incident = JSON.parse(samplePayload("https://veyra.example.com", "Incident")) as Record<string, unknown>;
    const alert = JSON.parse(samplePayload("https://veyra.example.com", "Alert")) as Record<string, unknown>;

    expect(incident.event).toBe("incident.opened");
    expect(incident).toHaveProperty("incident.acknowledgeUrl", expect.stringMatching(/\?act=acknowledge$/));
    expect(alert.event).toBe("escalated");
    expect(alert).toHaveProperty("alert.rule", "error-rate");
  });
});
