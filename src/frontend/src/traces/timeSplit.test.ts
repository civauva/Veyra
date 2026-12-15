import { describe, expect, it } from "vitest";

import type { TimeSplit, TraceSpan } from "../api/types";
import {
  largestLayer,
  layerDetail,
  layerPieces,
  layerSpans,
  layerStory,
  layerTotals,
  percent,
  splitParts,
  splitSentence,
} from "./timeSplit";

const click: TimeSplit = {
  totalMs: 1840,
  browserMs: 930,
  browserBeforeMs: 120,
  browserAfterMs: 810,
  networkMs: 210,
  network: { dnsMs: 0, connectMs: 40, tlsMs: 40 },
  backendMs: 380,
  databaseMs: 190,
  otherMs: 130,
  startsAt: "click",
  action: "Save order",
  statements: 3,
  otherTargets: ["payments-api"],
};

describe("splitParts", () => {
  it("lays the click out in the order it was lived, the drawing last", () => {
    const parts = splitParts(click);

    expect(parts.map((part) => part.key)).toEqual([
      "browser-before",
      "network",
      "backend",
      "database",
      "other",
      "browser-after",
    ]);
    expect(parts.at(-1)?.after).toBe(true);
    expect(parts.reduce((sum, part) => sum + part.share, 0)).toBeCloseTo(1, 6);
  });

  it("leaves out the layers a server's trace has not", () => {
    const server = {
      ...click,
      browserMs: 0,
      browserBeforeMs: 0,
      browserAfterMs: 0,
      networkMs: 0,
      startsAt: "server" as const,
    };

    expect(splitParts(server).map((part) => part.layer)).toEqual(["backend", "database", "other"]);
  });
});

describe("splitSentence", () => {
  it("names the largest layer and still says what the database took", () => {
    const sentence = splitSentence(click);

    expect(sentence.layer).toBe("browser");
    expect(sentence.lead).toContain("1.84 s from the click to the screen");
    expect(sentence.rest).toContain("810 ms of it was drawing the answer");
    expect(sentence.rest).toContain("The database took 190 ms, 10%.");
  });
});

describe("the legend", () => {
  it("totals the layers and finds the largest", () => {
    expect(layerTotals(click).map((total) => total.layer)).toEqual([
      "browser",
      "network",
      "backend",
      "database",
      "other",
    ]);
    expect(largestLayer(click)?.layer).toBe("browser");
  });

  it("says what each layer's time was spent on", () => {
    expect(layerDetail(click, "database")).toBe("3 statements");
    expect(layerDetail(click, "other")).toBe("payments-api");
    expect(layerDetail(click, "network")).toContain("TLS 40 ms");
  });

  it("says a tiny share is under a percent", () => {
    expect(percent(0.001)).toBe("<1%");
    expect(percent(0.51)).toBe("51%");
  });
});

describe("a layer's details", () => {
  const span = (spanId: string, layer: "database" | "backend", durationMs: number) =>
    ({ spanId, name: spanId, layer, durationMs }) as unknown as TraceSpan;

  it("lists the layer's spans, the longest first, each against the longest", () => {
    const rows = layerSpans(
      [span("a", "database", 40), span("b", "backend", 900), span("c", "database", 160)],
      "database",
    );

    expect(rows.map((row) => row.span.spanId)).toEqual(["c", "a"]);
    expect(rows[1]?.ofLongest).toBeCloseTo(0.25, 6);
  });

  it("splits the network into the lookup, the connection, TLS, and the trip", () => {
    expect(layerPieces(click, "network")).toEqual([
      { name: "Name lookup (DNS)", ms: 0 },
      { name: "Connecting", ms: 0 },
      { name: "TLS handshake", ms: 40 },
      { name: "The trip and the wait", ms: 170 },
    ]);
  });

  it("says the drawing is the browser's larger part when it is", () => {
    expect(layerPieces(click, "browser").map((piece) => piece.name)).toEqual([
      "Before the first call",
      "Drawing the answer",
    ]);
    expect(layerStory(click, "browser")).toContain("after the answer arrived");
    expect(layerStory(click, "other")).toContain("payments-api");
  });
});
