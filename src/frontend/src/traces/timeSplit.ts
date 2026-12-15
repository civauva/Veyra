import type { SplitShare, TimeLayer, TimeSplit, TraceSpan } from "../api/types";
import { formatDuration } from "./traceMath";

/** One part of the bar of where the time went, in the order the click lived it (ADR 0086). */
export interface SplitPart {
  /** A key unique within the bar. */
  key: string;
  /** The layer it belongs to. */
  layer: TimeLayer;
  /** Its time, in milliseconds. */
  ms: number;
  /** Its share of the whole, 0 to 1. */
  share: number;
  /** Whether it is the browser drawing the answer, after the response arrived. */
  after: boolean;
}

/** A layer with its time, for the legend (ADR 0086). */
export interface LayerTotal {
  /** The layer. */
  layer: TimeLayer;
  /** Its time, in milliseconds. */
  ms: number;
  /** Its share of the whole, 0 to 1. */
  share: number;
}

/** What each layer is called on screen. */
export const layerNames: Record<TimeLayer, string> = {
  browser: "Browser",
  network: "Network and path",
  backend: "Backend",
  database: "Database",
  other: "Other calls",
};

/** The layers in the order a click lives them. */
export const layerOrder: TimeLayer[] = ["browser", "network", "backend", "database", "other"];

/** The time of one layer of a split. */
export function layerMs(split: TimeSplit | SplitShare, layer: TimeLayer): number {
  switch (layer) {
    case "browser":
      return split.browserMs;
    case "network":
      return split.networkMs;
    case "backend":
      return split.backendMs;
    case "database":
      return split.databaseMs;
    case "other":
      return split.otherMs;
  }
}

/** The layers with time, in the order a click lives them; a layer without any is left out. */
export function layerTotals(split: TimeSplit | SplitShare): LayerTotal[] {
  const whole = layerOrder.reduce((sum, layer) => sum + layerMs(split, layer), 0);

  return layerOrder
    .map((layer) => ({ layer, ms: layerMs(split, layer), share: whole > 0 ? layerMs(split, layer) / whole : 0 }))
    .filter((total) => total.ms > 0);
}

/**
 * The parts of the bar: the browser before the first call, the network, the services, the database, the other calls,
 * then the browser drawing the answer. Parts without time are left out.
 */
export function splitParts(split: TimeSplit): SplitPart[] {
  const middle = split.browserMs - split.browserBeforeMs - split.browserAfterMs;
  const parts: Omit<SplitPart, "share">[] = [
    { key: "browser-before", layer: "browser", ms: split.browserBeforeMs + Math.max(0, middle), after: false },
    { key: "network", layer: "network", ms: split.networkMs, after: false },
    { key: "backend", layer: "backend", ms: split.backendMs, after: false },
    { key: "database", layer: "database", ms: split.databaseMs, after: false },
    { key: "other", layer: "other", ms: split.otherMs, after: false },
    { key: "browser-after", layer: "browser", ms: split.browserAfterMs, after: true },
  ];
  const whole = parts.reduce((sum, part) => sum + part.ms, 0);

  return parts.filter((part) => part.ms > 0).map((part) => ({ ...part, share: whole > 0 ? part.ms / whole : 0 }));
}

/** The layer that took the most time, or null when none took any. */
export function largestLayer(split: TimeSplit | SplitShare): LayerTotal | null {
  return layerTotals(split).reduce<LayerTotal | null>(
    (most, total) => (!most || total.ms > most.ms ? total : most),
    null,
  );
}

/** A share as a whole percentage, such as `51%`; under half a percent says `<1%`. */
export function percent(share: number): string {
  return share > 0 && share < 0.005 ? "<1%" : `${Math.round(share * 100)}%`;
}

/**
 * The one sentence that says where the time went, the largest layer first, with what it means for the person who
 * thought the database was slow.
 */
export function splitSentence(split: TimeSplit): { lead: string; layer: TimeLayer | null; rest: string } {
  const most = largestLayer(split);

  if (!most) {
    return { lead: "", layer: null, rest: "The trace's spans took no measurable time." };
  }

  const from = split.startsAt === "click" ? "from the click to the screen" : "of the request";
  const lead = `Most of the ${formatDuration(split.totalMs)} ${from} went to the `;
  const amount = `: ${formatDuration(most.ms)}, ${percent(most.share)}.`;
  const drawing =
    most.layer === "browser" && split.browserAfterMs > 0
      ? ` ${formatDuration(split.browserAfterMs)} of it was drawing the answer after it arrived.`
      : "";
  const database = layerTotals(split).find((total) => total.layer === "database");
  const databaseNote =
    most.layer !== "database" && database
      ? ` The database took ${formatDuration(database.ms)}, ${percent(database.share)}.`
      : "";

  return { lead, layer: most.layer, rest: `${amount}${drawing}${databaseNote}` };
}

/** A duration for a chip: none at all says 0, not 0 µs. */
function brief(milliseconds: number): string {
  return milliseconds <= 0 ? "0" : formatDuration(milliseconds);
}

/** What a layer's chip says under its time: how the time was spent, when the split knows. */
export function layerDetail(split: TimeSplit, layer: TimeLayer): string {
  switch (layer) {
    case "browser":
      return split.startsAt === "click"
        ? `${brief(split.browserBeforeMs)} before the call · ${brief(split.browserAfterMs)} drawing`
        : "the page's own work";
    case "network":
      return split.network
        ? `DNS ${brief(split.network.dnsMs)} · connect ${brief(split.network.connectMs)} · TLS ${brief(split.network.tlsMs)}`
        : "the call minus the server's own span";
    case "backend":
      return "the services' own work";
    case "database":
      return split.statements === 1 ? "1 statement" : `${split.statements} statements`;
    case "other":
      return split.otherTargets.length > 0 ? split.otherTargets.join(", ") : "calls Veyra cannot see into";
  }
}

/** The colour each layer's spans are drawn in on the waterfall, readable on light and dark (ADR 0086). */
export const layerColors: Record<TimeLayer, string> = {
  browser: "#a78bfa",
  network: "#60a5fa",
  backend: "#22d3ee",
  database: "#34d399",
  other: "#f5b942",
};

/** Whether a trace's spans are drawn by layer: when a browser started it, so the layers tell the story. */
export function drawnByLayer(split: TimeSplit | null | undefined): boolean {
  return split != null && split.startsAt !== "server";
}

/** One span of a layer, for the layer's details (ADR 0086). */
export interface LayerSpan {
  /** The span. */
  span: TraceSpan;
  /** Its time: its duration, or for a folded row the runs' time together. */
  ms: number;
  /** Its time against the layer's longest span, 0 to 1, for the meter in its row. */
  ofLongest: number;
}

/** The spans of one layer, the longest first: what the layer's time was spent in. */
export function layerSpans(spans: TraceSpan[], layer: TimeLayer): LayerSpan[] {
  const found = spans
    .filter((span) => span.layer === layer)
    .map((span) => ({ span, ms: span.fold ? span.fold.totalMs : span.durationMs }))
    .sort((a, b) => b.ms - a.ms || a.span.name.localeCompare(b.span.name));
  const longest = found[0]?.ms ?? 0;

  return found.map((one) => ({ ...one, ofLongest: longest > 0 ? one.ms / longest : 0 }));
}

/** A part of a layer's time the browser measured, such as the DNS lookup of the network. */
export interface LayerPiece {
  /** What it is. */
  name: string;
  /** Its time, in milliseconds. */
  ms: number;
}

/**
 * The pieces a layer's time is known to be made of: the browser's time before the call and its drawing after it, and
 * the network's lookup, connection, and the rest of the trip. Empty for a layer the split does not divide.
 */
export function layerPieces(split: TimeSplit, layer: TimeLayer): LayerPiece[] {
  if (layer === "browser" && split.startsAt === "click") {
    const between = Math.max(0, split.browserMs - split.browserBeforeMs - split.browserAfterMs);

    return [
      { name: "Before the first call", ms: split.browserBeforeMs },
      ...(between > 0 ? [{ name: "Between the calls", ms: between }] : []),
      { name: "Drawing the answer", ms: split.browserAfterMs },
    ];
  }

  if (layer === "network" && split.network) {
    const { dnsMs, connectMs, tlsMs } = split.network;

    return [
      { name: "Name lookup (DNS)", ms: dnsMs },
      { name: "Connecting", ms: Math.max(0, connectMs - tlsMs) },
      { name: "TLS handshake", ms: tlsMs },
      { name: "The trip and the wait", ms: Math.max(0, split.networkMs - dnsMs - connectMs) },
    ];
  }

  return [];
}

/** What a layer's time means and where to look to make it shorter, for its details. */
export function layerStory(split: TimeSplit, layer: TimeLayer): string {
  switch (layer) {
    case "browser":
      return split.browserAfterMs > split.browserBeforeMs
        ? "Most of the page's own time came after the answer arrived: drawing it. Large lists, layout, and work the page does on the data are the usual reasons; render less at once, or do the work on the server."
        : "Most of the page's own time came before its first call: handling the click. Work done before the call, such as validation or building the request, is the usual reason.";
    case "network":
      return "The time between the page and the server: the call's time minus the server's own span. A long trip and wait points at distance, a proxy or gateway in front of the server, or a queue before the service starts on the request.";
    case "backend":
      return "The services' own work, without the database and the calls they make. Its longest spans are where the code spent the time; open one to see its attributes and its logs.";
    case "database":
      return `${split.statements === 1 ? "One statement" : `${split.statements} statements`} ran for this click. Open a statement to see its text, how long it took, and the query's own page with its plan.`;
    case "other":
      return split.otherTargets.length > 0
        ? `Calls Veyra cannot see into: ${split.otherTargets.join(", ")}. Instrument them with OpenTelemetry, and their time splits further.`
        : "Calls Veyra cannot see into, such as a service that sends no traces or a queue. Instrument them with OpenTelemetry, and their time splits further.";
  }
}
