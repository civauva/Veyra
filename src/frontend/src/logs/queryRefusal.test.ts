import { describe, expect, it } from "vitest";

import { ApiError } from "../api/client";
import { narrowHref, rangeWords, refusalOf } from "./queryRefusal";

describe("refusalOf", () => {
  it("reads the title, the hints, and the range of a 422", () => {
    const failure = new ApiError(422, "Too many", {
      title: "This query would check 1,440,000 records one by one; the most is 150,000.",
      hints: ["Narrow the range to the last 2 hours.", 7, "Add a service, such as service:orders."],
      rangeSeconds: 7200,
    });

    expect(refusalOf(failure)).toEqual({
      title: "This query would check 1,440,000 records one by one; the most is 150,000.",
      hints: ["Narrow the range to the last 2 hours.", "Add a service, such as service:orders."],
      rangeSeconds: 7200,
    });
  });

  it("has no range when none would fit, and no hints when the body has none", () => {
    expect(refusalOf(new ApiError(422, "Ran past its time", { rangeSeconds: null }))).toEqual({
      title: "Ran past its time",
      hints: [],
      rangeSeconds: null,
    });
  });

  it("is null for any other failure", () => {
    expect(refusalOf(new ApiError(400, "Expected a value"))).toBeNull();
    expect(refusalOf(new Error("offline"))).toBeNull();
  });
});

describe("rangeWords", () => {
  it.each([
    [86_400, "the last day"],
    [172_800, "the last 2 days"],
    [3_600, "the last hour"],
    [7_200, "the last 2 hours"],
    [5_400, "the last 90 minutes"],
    [60, "the last minute"],
    [30, "the last 30 seconds"],
  ])("says %i seconds as %s", (seconds, words) => {
    expect(rangeWords(seconds)).toBe(words);
  });
});

describe("narrowHref", () => {
  it("leads to the same view over the range ending where the read ended", () => {
    const href = narrowHref(
      7200,
      new Date("2026-12-06T12:00:00.000Z"),
      "/explore/logs",
      new URLSearchParams("q=Elapsed%3E5&range=7d"),
    );

    expect(href).toBe("/explore/logs?q=Elapsed%3E5&from=2026-12-06T10%3A00%3A00.000Z&to=2026-12-06T12%3A00%3A00.000Z");
  });

  it("is null when no range would fit", () => {
    expect(narrowHref(null, new Date(), "/explore/logs", new URLSearchParams())).toBeNull();
  });
});
