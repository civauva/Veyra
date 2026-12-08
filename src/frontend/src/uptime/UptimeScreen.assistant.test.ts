import { describe, expect, it } from "vitest";

import { uptimeList } from "./testUptime";
import { readUptime } from "./UptimeScreen.assistant";

describe("the uptime checks' reading", () => {
  it("counts the checks down and starts at the list", () => {
    const reading = readUptime(uptimeList);

    expect(reading.verdict).toMatchObject({ headline: "One check down.", tone: "bad" });
    expect(reading.start).toBe("list");
  });

  it("says nothing is down, with the ones waiting and paused", () => {
    const reading = readUptime({ ...uptimeList, down: 0 });

    expect(reading.verdict).toMatchObject({
      headline: "Nothing down.",
      text: "2 up, 1 waiting, 1 paused.",
      tone: "ok",
    });
  });

  it("judges nothing without a check", () => {
    expect(readUptime({ checks: [], up: 0, down: 0, waiting: 0, paused: 0 }).verdict.tone).toBe("none");
  });
});
