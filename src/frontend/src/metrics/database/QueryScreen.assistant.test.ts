import { describe, expect, it } from "vitest";

import { queryAssistant, readQuery } from "./QueryScreen.assistant";
import { queryView } from "./testDatabase";

describe("a statement's reading", () => {
  it("names the worst advice and starts at how to fix it", () => {
    const reading = readQuery(queryView);

    expect(reading.verdict).toMatchObject({ headline: "Needs tuning.", tone: "warn" });
    expect(reading.verdict.text).toContain("A parameter has the wrong type");
    expect(reading.start).toBe("fix");
  });

  it("never reads a caution as needing care", () => {
    const caution = queryView.advice.map((advice) => ({ ...advice, severity: "caution" as const }));
    const reading = readQuery({ ...queryView, advice: caution });

    expect(reading.verdict).toMatchObject({ headline: "Could be faster.", tone: "none" });
  });

  it("reads a statement without advice as fine", () => {
    const reading = readQuery({ ...queryView, advice: [] });

    expect(reading.verdict).toMatchObject({ headline: "Nothing wrong shows.", tone: "ok" });
    expect(reading.start).toBeUndefined();
  });

  it("leaves the Query Store history to Advanced", () => {
    expect(queryAssistant.parts.find((part) => part.id === "history")?.advanced).toBe(true);
  });
});
