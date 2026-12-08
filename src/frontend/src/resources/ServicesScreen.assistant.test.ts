import { describe, expect, it } from "vitest";

import type { ServicesHeader } from "../api/types";
import { readServices } from "./ServicesScreen.assistant";

/** A header with the counts given and every service healthy otherwise. */
function header(counts: Partial<Pick<ServicesHeader, "total" | "critical" | "warning" | "silent">>): ServicesHeader {
  return { total: 6, healthy: 6, critical: 0, warning: 0, silent: 0, ...counts } as ServicesHeader;
}

describe("the Services screen's reading", () => {
  it("puts critical services before warnings and starts at the list", () => {
    const reading = readServices(header({ critical: 2, warning: 1 }));

    expect(reading.verdict).toMatchObject({ headline: "2 services critical.", tone: "bad" });
    expect(reading.start).toBe("list");
  });

  it("names silent services when nothing alerts", () => {
    const reading = readServices(header({ silent: 1 }));

    expect(reading.verdict).toMatchObject({ headline: "One service silent.", tone: "warn" });
  });

  it("says every service is healthy, and judges nothing without services", () => {
    expect(readServices(header({})).verdict).toMatchObject({ headline: "Every service healthy.", tone: "ok" });
    expect(readServices(header({ total: 0 })).verdict.tone).toBe("none");
  });
});
