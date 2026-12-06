import { describe, expect, it } from "vitest";
import { absorbLogFilters, exploreQuery, exploreWith } from "./exploreAddress";

/** The parameters of an address, for comparing them without their order and encoding. */
function paramsOf(address: string): Record<string, string> {
  return Object.fromEntries(new URLSearchParams(address.split("?")[1] ?? ""));
}

describe("exploreWith", () => {
  it("ExploreWith_ATabsOwnChoices_KeepsThemOnTheTab", () => {
    const address = exploreWith("traces", { service: "checkout", show: "failed", range: "6h" });

    expect(address.split("?")[0]).toBe("/explore/traces");
    expect(paramsOf(address)).toEqual({ service: "checkout", show: "failed", range: "6h" });
  });

  it("ExploreWith_TheLogExplorersFilters_WritesThemAsTermsOfTheQuery", () => {
    const address = exploreWith("logs", "range=1h&severity=Error&service=checkout&around=2026-12-03T10%3A00%3A00.000Z");

    expect(address.split("?")[0]).toBe("/explore/logs");
    expect(paramsOf(address)).toEqual({
      range: "1h",
      around: "2026-12-03T10:00:00.000Z",
      q: "service:checkout AND level>=error",
    });
  });

  it("ExploreWith_NoParameters_IsTheTabsPath", () => {
    expect(exploreWith("metrics", {})).toBe("/explore/metrics");
  });
});

describe("absorbLogFilters", () => {
  it("AbsorbLogFilters_TextWordsThatReadAsTerms_StayWordsOfTheMessage", () => {
    const absorbed = absorbLogFilters(new URLSearchParams({ text: 'status:500 OR a"b' }));

    expect(absorbed?.get("q")).toBe('"status:500" AND "OR" AND "a\\"b"');
  });
});

describe("exploreQuery", () => {
  it("ExploreQuery_WithTheAddress_KeepsItsRange", () => {
    const current = new URLSearchParams({ range: "6h", sort: "count" });

    expect(exploreQuery("logs", " service:api ", current)).toBe("/explore/logs?q=service%3Aapi&range=6h");
    expect(exploreQuery("logs", "service:api")).toBe("/explore/logs?q=service%3Aapi");
  });
});
