import { describe, expect, it } from "vitest";

import type { IncidentDetails, IncidentItem } from "../../../api/types";
import { incidentDetails } from "../../../incidents/testIncidents";
import { incidentAssistant, readIncident } from "./ConsoleIncident.assistant";

/** INC-42's details with the incident changed as given. */
function details(change: Partial<IncidentItem>): IncidentDetails {
  return { ...incidentDetails, incident: { ...incidentDetails.incident, ...change } };
}

describe("an incident's reading", () => {
  it("asks to start at Now when it is critical and nobody took it", () => {
    const reading = readIncident(details({ severity: "Critical", state: "open", quietSince: null }));

    expect(reading.verdict).toMatchObject({ headline: "Critical, and nobody on it.", tone: "bad" });
    expect(reading.start).toBe("now");
  });

  it("names who took it and asks for no start", () => {
    const reading = readIncident(details({ severity: "Warning", state: "acknowledged", acknowledgedBy: "Ana" }));

    expect(reading.verdict).toMatchObject({ headline: "Acknowledged by Ana.", tone: "warn" });
    expect(reading.start).toBeUndefined();
  });

  it("says a quiet incident waits to resolve", () => {
    const reading = readIncident(details({ state: "open", quietSince: "2026-11-26T08:00:00.000Z" }));

    expect(reading.verdict).toMatchObject({ headline: "Quiet.", tone: "ok" });
    expect(reading.start).toBeUndefined();
  });

  it("says a resolved incident is fine", () => {
    expect(readIncident(details({ state: "resolved" })).verdict.tone).toBe("ok");
  });

  it("says how to fix it in Simple and leaves Timeline to Advanced", () => {
    const fix = incidentAssistant.parts.find((part) => part.id === "fix");

    expect(fix?.advanced).toBeUndefined();
    expect(fix?.says).toContain("likely cause");
    expect(incidentAssistant.parts.find((part) => part.id === "strip")?.says).toContain("in Advanced Timeline");
  });

  it("asks its question by the incident's key", () => {
    expect(incidentAssistant.question?.(details({ key: "INC-42" }))).toBe(
      "What spreads where in INC-42, and what ends it?",
    );
  });
});
