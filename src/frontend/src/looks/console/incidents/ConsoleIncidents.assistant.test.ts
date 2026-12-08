import { describe, expect, it } from "vitest";

import { openIncident, resolvedIncident } from "../../../incidents/testIncidents";
import { readIncidents } from "./ConsoleIncidents.assistant";

describe("the Incidents screen's reading", () => {
  it("says a critical incident nobody took is open and starts at the list", () => {
    const reading = readIncidents([openIncident, resolvedIncident]);

    expect(reading.verdict).toMatchObject({ headline: "One critical incident open.", tone: "bad" });
    expect(reading.start).toBe("list");
  });

  it("says a warning nobody took needs care", () => {
    const reading = readIncidents([{ ...openIncident, severity: "Warning" }]);

    expect(reading.verdict).toMatchObject({ headline: "One incident open.", tone: "warn" });
    expect(reading.start).toBe("list");
  });

  it("asks for no start when someone took every open incident", () => {
    const reading = readIncidents([{ ...openIncident, state: "acknowledged", acknowledgedBy: "Ana" }]);

    expect(reading.verdict).toMatchObject({ headline: "One incident acknowledged.", tone: "warn" });
    expect(reading.start).toBeUndefined();
  });

  it("says nothing is open when every incident resolved", () => {
    const reading = readIncidents([resolvedIncident]);

    expect(reading.verdict).toMatchObject({ headline: "No incident open.", tone: "ok" });
    expect(reading.start).toBeUndefined();
  });
});
