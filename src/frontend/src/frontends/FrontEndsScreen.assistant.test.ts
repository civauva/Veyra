import { describe, expect, it } from "vitest";

import type { FrontEnd } from "../api/types";
import { readFrontEnds } from "./FrontEndsScreen.assistant";

const never = { takenAt: null, takenOrigin: null, refusedAt: null, refusedOrigin: null };

const shop: FrontEnd = {
  id: "f1",
  name: "Shop web app",
  service: "shop-web",
  environment: "production",
  origins: ["https://shop.example.com"],
  allowLocalDevelopment: false,
  lastHour: { taken: 10, refusedByOrigin: 0, refusedByLimit: 0 },
  seen: { ...never, takenAt: "2026-12-17T09:00:00Z" },
};

describe("the front ends' reading", () => {
  it("leads with a refused page and starts at the list", () => {
    const reading = readFrontEnds([shop, { ...shop, id: "f2", seen: { ...never, refusedAt: "2026-12-17T09:00:00Z" } }]);

    expect(reading.verdict).toMatchObject({ headline: "One front end had a page refused.", tone: "bad" });
    expect(reading.start).toBe("list");
  });

  it("says which wait for their first page", () => {
    expect(readFrontEnds([shop, { ...shop, id: "f2", seen: never }]).verdict).toMatchObject({
      headline: "One front end is waiting.",
      tone: "warn",
    });
  });

  it("says every front end is sending, and judges nothing without one", () => {
    expect(readFrontEnds([shop]).verdict.tone).toBe("ok");
    expect(readFrontEnds([]).verdict.tone).toBe("none");
  });
});
