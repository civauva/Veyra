import { describe, expect, it } from "vitest";

import {
  certificateWords,
  checkPath,
  intervalWords,
  msWords,
  sinceWords,
  spanWords,
  targetWords,
  uptimeWords,
  parseWatches,
  watchesPath,
  watchesWords,
} from "./uptimeWords";

const now = Date.parse("2026-12-01T12:00:00Z");

describe("uptimeWords", () => {
  it("uptimeWords_SharesOfTheRange_NeverRoundUpToAFullHundred", () => {
    expect(uptimeWords(1)).toBe("100%");
    expect(uptimeWords(0.99999)).toBe("99.99%");
    expect(uptimeWords(0.9995)).toBe("99.95%");
    expect(uptimeWords(0.973)).toBe("97.3%");
    expect(uptimeWords(null)).toBe("—");
  });

  it("msWords_ResponseTimes_InMillisecondsThenSeconds", () => {
    expect(msWords(84.4)).toBe("84 ms");
    expect(msWords(1234)).toBe("1.2 s");
    expect(msWords(null)).toBe("—");
  });

  it("spanWords_Spans_InTheirLargestUnits", () => {
    expect(spanWords(45_000)).toBe("45 s");
    expect(spanWords(12 * 60_000)).toBe("12 min");
    expect(spanWords((3 * 60 + 5) * 60_000)).toBe("3 h 5 min");
    expect(spanWords(2 * 86_400_000)).toBe("2 d");
  });

  it("sinceWords_EachState_SaysForHowLong", () => {
    expect(sinceWords({ state: "down", since: "2026-12-01T11:48:00Z", kind: "http" }, now)).toBe("down for 12 min");
    expect(sinceWords({ state: "up", since: "2026-11-29T08:00:00Z", kind: "http" }, now)).toBe("up for 2 d 4 h");
    expect(sinceWords({ state: "waiting", since: null, kind: "http" }, now)).toBe("waiting for its first run");
    expect(sinceWords({ state: "waiting", since: null, kind: "windows-service" }, now)).toBe(
      "waiting for the Windows service's first event",
    );
  });

  it("targetWords_WindowsService_NamesTheServiceAndItsHost", () => {
    expect(targetWords({ kind: "windows-service", target: "win-01", service: "Spooler" })).toBe("Spooler on win-01");
    expect(targetWords({ kind: "tcp", target: "db-01:5432", service: null })).toBe("db-01:5432");
  });

  it("intervalWords_WholeMinutes_AreSaidInMinutes", () => {
    expect(intervalWords({ kind: "http", intervalSeconds: 60 })).toBe("every 60 s");
    expect(intervalWords({ kind: "http", intervalSeconds: 300 })).toBe("every 5 min");
    expect(intervalWords({ kind: "windows-service", intervalSeconds: 60 })).toBe("on every change");
  });

  it("certificateWords_DaysLeft_AgreeWithTheRulesLevels", () => {
    expect(certificateWords("2026-12-31T12:00:00Z", now)).toEqual({ text: "in 30 days", tone: "good", days: 30 });
    expect(certificateWords("2026-12-11T12:00:00Z", now)?.tone).toBe("wait");
    expect(certificateWords("2026-12-03T12:00:00Z", now)?.tone).toBe("bad");
    expect(certificateWords("2026-12-01T18:00:00Z", now)?.text).toBe("today");
    expect(certificateWords("2026-11-30T12:00:00Z", now)?.text).toBe("expired");
    expect(certificateWords(null, now)).toBeNull();
  });

  it("checkPath_Id_IsItsPage", () => {
    expect(checkPath("a b")).toBe("/uptime/a%20b");
  });

  it("watchesPath_ServiceOrHost_IsItsPageInItsEnvironment", () => {
    expect(watchesPath({ kind: "service", name: "shop web" }, "production")).toBe(
      "/metrics/services/shop%20web?environment=production",
    );
    expect(watchesPath({ kind: "host", name: "win-01" }, "production")).toBe("/metrics/hosts/win-01");
  });

  it("parseWatches_AddressValue_IsAServiceOrHostOrNothing", () => {
    expect(parseWatches("service:shop-web")).toEqual({ kind: "service", name: "shop-web" });
    expect(parseWatches(" Host : win-01")).toEqual({ kind: "host", name: "win-01" });
    expect(parseWatches("database:orders")).toBeNull();
    expect(parseWatches("service:")).toBeNull();
    expect(parseWatches(null)).toBeNull();
  });

  it("watchesWords_ServiceOrHost_SaysWhichItIs", () => {
    expect(watchesWords({ kind: "service", name: "shop-web" })).toBe("the service shop-web");
    expect(watchesWords({ kind: "host", name: "win-01" })).toBe("the host win-01");
  });
});
