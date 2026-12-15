import { describe, expect, it } from "vitest";

import type { UptimeCheck } from "../api/types";
import { checkAssistant, readCheck } from "./CheckScreen.assistant";
import { shopCheck, shopDetail, uptimeNow } from "./testUptime";

/** The shop's check, changed as given, read at the fixtures' time. */
function page(fields: Partial<UptimeCheck> = {}) {
  return { details: { ...shopDetail, check: { ...shopCheck, ...fields } }, now: Date.parse(uptimeNow) };
}

describe("an uptime check's reading", () => {
  it("says it is down with what the last run found, and starts at what needs you", () => {
    const reading = readCheck(page());

    expect(reading.verdict).toMatchObject({ headline: "Down.", tone: "bad" });
    expect(reading.verdict.text).toContain("Status 503, expected 200-399");
    expect(reading.start).toBe("needs");
  });

  it("warns of a certificate that expires within 14 days", () => {
    const reading = readCheck(page({ state: "up", certificateExpiresAt: "2026-12-11T00:00:00Z" }));

    expect(reading.verdict).toMatchObject({ headline: "Certificate expires in 9 days.", tone: "warn" });
    expect(reading.start).toBe("figures");
  });

  it("says it is up when all is well, and judges nothing while paused", () => {
    expect(readCheck(page({ state: "up", certificateExpiresAt: null })).verdict).toMatchObject({
      headline: "Up.",
      tone: "ok",
    });
    expect(readCheck(page({ state: "paused", certificateExpiresAt: null })).verdict.tone).toBe("none");
    expect(checkAssistant.question?.(page())).toBe("Is Shop up?");
  });

  it("says Advanced shows the last run", () => {
    expect(checkAssistant.parts.find((part) => part.id === "figures")?.says).toContain("Advanced shows the last run");
  });
});
