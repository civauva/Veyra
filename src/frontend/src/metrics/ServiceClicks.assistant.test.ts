import { describe, expect, it } from "vitest";

import { serviceClicksAssistant } from "./ServiceClicks.assistant";

describe("serviceClicksAssistant", () => {
  it("ServiceClicksAssistant_Parts_ExplainTheSplitAndTheCatchListInReadingOrder", () => {
    expect(serviceClicksAssistant.route).toBe("service");
    expect(serviceClicksAssistant.parts.map((part) => part.id)).toEqual([
      "state",
      "areas",
      "actions",
      "catch",
      "ended",
    ]);

    const says = (id: string) => serviceClicksAssistant.parts.find((part) => part.id === id)?.says;

    expect(says("actions")).toContain("typical click (p50)");
    expect(says("actions")).toContain("opens the slowest click's trace");
    expect(says("catch")).toContain("Trace me");
    expect(serviceClicksAssistant.parts.find((part) => part.id === "ended")?.advanced).toBe(true);
  });

  it("ServiceClicksAssistant_Question_NamesTheApp", () => {
    expect(serviceClicksAssistant.question?.({ service: "shop-web" })).toBe(
      "Where does the time of shop-web's clicks go?",
    );
  });
});
