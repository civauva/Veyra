import { beforeEach, describe, expect, it } from "vitest";

import { setDisplayZone } from "../time/zone";
import { actOf, noticeWords, quietMarkWords, quietWords } from "./incidentWords";
import { openIncident } from "./testIncidents";

beforeEach(() => setDisplayZone("UTC"));

describe("quietWords", () => {
  it("says since when a quiet incident is quiet and when it resolves (ADR 0064)", () => {
    expect(
      quietWords({ ...openIncident, quietSince: "2026-11-26T10:42:00Z", resolvesAt: "2026-11-26T10:47:00Z" }),
    ).toBe("Quiet since 10:42 · resolves at 10:47");
  });

  it("says nothing for an incident with an open alert, or one that resolved", () => {
    expect(quietWords(openIncident)).toBeNull();
    expect(
      quietWords({
        ...openIncident,
        state: "resolved",
        quietSince: "2026-11-26T10:42:00Z",
        resolvesAt: "2026-11-26T10:47:00Z",
      }),
    ).toBeNull();
  });
});

describe("quietMarkWords", () => {
  it("quietMarkWords_QuietIncident_SaysWhenItResolves", () => {
    expect(
      quietMarkWords({ ...openIncident, quietSince: "2026-11-26T10:42:00Z", resolvesAt: "2026-11-26T10:47:00Z" }),
    ).toBe("Quiet · resolves at 10:47");
  });

  it("quietMarkWords_TimesInTheDisplayZone_ShowTheZonesClock", () => {
    setDisplayZone("Europe/Berlin");

    expect(
      quietMarkWords({ ...openIncident, quietSince: "2026-11-26T10:42:00Z", resolvesAt: "2026-11-26T10:47:00Z" }),
    ).toBe("Quiet · resolves at 11:47");
  });

  it("quietMarkWords_QuietWithoutAnEnd_SaysQuietOnly", () => {
    expect(quietMarkWords({ ...openIncident, quietSince: "2026-11-26T10:42:00Z", resolvesAt: null })).toBe("Quiet");
  });

  it("quietMarkWords_OpenAlertOrResolved_SaysNothing", () => {
    expect(quietMarkWords(openIncident)).toBeNull();
    expect(
      quietMarkWords({
        ...openIncident,
        state: "resolved",
        quietSince: "2026-11-26T10:42:00Z",
        resolvesAt: "2026-11-26T10:47:00Z",
      }),
    ).toBeNull();
  });
});

describe("noticeWords", () => {
  it("names what each incident message told", () => {
    expect(noticeWords("Opened")).toBe("Opened message");
    expect(noticeWords("Worsened")).toBe("Now Critical message");
    expect(noticeWords("Reminder")).toBe("Reminder");
    expect(noticeWords("Acknowledged")).toBe("Acknowledged message");
    expect(noticeWords("Resolved")).toBe("Resolved message");
  });
});

describe("actOf", () => {
  it("reads only the acts a message's links ask for", () => {
    expect(actOf("acknowledge")).toBe("acknowledge");
    expect(actOf("ignore")).toBe("ignore");
    expect(actOf("delete")).toBeNull();
    expect(actOf(null)).toBeNull();
  });
});
