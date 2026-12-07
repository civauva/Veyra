import { describe, expect, it } from "vitest";

import {
  activitySummary,
  audienceSummary,
  remindWords,
  samplePayload,
  sendSummary,
  toggledInput,
  waitWords,
} from "./channelFormat";
import { onCall, opsAlerts, weekendTeam } from "./testChannels";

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

describe("audienceSummary", () => {
  it("says a channel for everyone hears of every area, and names no quiet hours it does not keep", () => {
    expect(audienceSummary(opsAlerts)).toBe("For everyone · every area");
  });

  it("names a team's channel's team, its areas, and its quiet hours, briefly", () => {
    expect(audienceSummary(weekendTeam)).toBe(
      "For DBA · Databases, Jobs · quiet 22:00–07:00 Europe/Berlin and weekends",
    );
  });

  it("leaves the weekends out when only the nights are quiet", () => {
    const nights = { from: "22:00", until: "07:00", timeZone: "UTC", weekends: false };

    expect(audienceSummary({ ...opsAlerts, quietHours: nights })).toBe(
      "For everyone · every area · quiet 22:00–07:00 UTC",
    );
  });

  it("says when the channel's team was deleted", () => {
    expect(audienceSummary({ ...weekendTeam, teamName: null })).toMatch(/^For a deleted team · /);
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

  it("keeps who it is for, its areas, and its quiet hours (ADR 0065)", () => {
    expect(toggledInput(weekendTeam, true)).toMatchObject({
      enabled: true,
      audience: { team: "team-dba" },
      areas: ["Databases", "Jobs"],
      quietHours: { from: "22:00", until: "07:00", timeZone: "Europe/Berlin", weekends: true },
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
