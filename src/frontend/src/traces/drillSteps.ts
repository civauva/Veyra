import type { TimeLayer, Trace, TraceSpan } from "../api/types";
import { callTargets, callTree, databaseName, layerOfSpan, outsideName, whereOf, type CallTarget } from "./callTree";
import { layerDetail, layerNames, layerPieces, layerSpans, layerTotals, percent } from "./timeSplit";

/**
 * Drilling into where the time went (ADR 0086), one step at a time: the click's layers, a layer's requests or
 * databases, a request's targets, a target's spans, until a span or a piece of time that goes no deeper. Each step is
 * one list; the path of keys picked is kept in the address, so the steps can be drawn as columns side by side, folded
 * into rails, or one at a time on a phone, and Back walks them back.
 */

/** One row of a step: a layer, a request, a target, a span, or a piece of time the browser measured. */
export interface StepRow {
  /** Its key, unique within its step, as the address writes it. */
  key: string;
  /** What it is called. */
  name: string;
  /** What is inside it, said before it is opened, such as `database · 2 statements`. */
  inside: string;
  /** Its time, in milliseconds. */
  ms: number;
  /** The layer it is drawn in. */
  layer: TimeLayer;
  /** Whether it opens a step of its own; when not, it ends the drill on its details. */
  goes: boolean;
  /** The span it stands for, when it is one. */
  spanId: string | null;
}

/** One step of the drill: a list of rows, the one picked, and what it is the time of. */
export interface Step {
  /** The key of the row that opened it, or an empty string for the first step. */
  key: string;
  /** Its title: the row that opened it, or the click. */
  title: string;
  /** Its time and where it ran, such as `700 ms · whole request on shop-api`. */
  sub: string;
  /** The layer its title is drawn in. */
  layer: TimeLayer;
  /** Its time, in milliseconds. */
  ms: number;
  /** Its rows, the largest first, but for the click's layers, which keep the order a click lives them. */
  rows: StepRow[];
  /** The key of the row picked in it, or null when none is. */
  picked: string | null;
}

/** Where the drill ends: a row that goes no deeper, with the step it is in. */
export interface DrillLeaf {
  /** The row. */
  row: StepRow;
  /** The step it is in. */
  step: Step;
  /** Its span, or null for a piece of time the browser measured. */
  span: TraceSpan | null;
}

/** The drill drawn from a path of keys. */
export interface Drill {
  /** The steps, the click's first. */
  steps: Step[];
  /** The row the drill ends on, or null while it ends on a step. */
  leaf: DrillLeaf | null;
  /** The keys that still lead somewhere in this trace; a key it no longer has ends the path. */
  path: string[];
}

/** A step before its rows and its pick. */
type StepHead = Omit<Step, "picked" | "rows">;

/** What a row opens. */
type Opens =
  | { kind: "layer"; layer: TimeLayer }
  | { kind: "inside"; span: TraceSpan }
  | { kind: "target"; target: CallTarget }
  | { kind: "group"; spans: TraceSpan[]; where: string | null };

/** A row with what it opens, before it is shown. */
interface Built extends StepRow {
  /** What it opens; null for a leaf. */
  opens: Opens | null;
}

/** What each piece of time the browser measured is, said in its row. */
const pieceInside: Record<string, string> = {
  "Before the first call": "handling the click, building the request",
  "Between the calls": "the page's work between its calls",
  "Drawing the answer": "layout, style, and paint",
  "Name lookup (DNS)": "finding the server's address",
  Connecting: "opening the connection",
  "TLS handshake": "agreeing on the encryption",
  "The trip and the wait": "there and back, and the wait in between",
};

/** The time a span stands for: its duration, or for a folded row the runs' time together. */
function timeOf(span: TraceSpan): number {
  return span.fold ? span.fold.totalMs : span.durationMs;
}

/** A count with its noun, such as `1 statement` or `3 statements`. */
function count(value: number, noun: string): string {
  return `${value} ${noun}${value === 1 ? "" : "s"}`;
}

/** The largest first, then by name, so a list reads the same each time. */
function largestFirst<T extends { ms: number; name: string }>(rows: T[]): T[] {
  return rows.slice().sort((a, b) => b.ms - a.ms || a.name.localeCompare(b.name));
}

/** The requests servers answered that no other server request holds: what the click reached. */
function servedRequests(spans: TraceSpan[]): TraceSpan[] {
  const byId = new Map(spans.map((span) => [span.spanId, span]));
  const served = (span: TraceSpan) => span.kind === "Server" && layerOfSpan(span) === "backend";

  return spans.filter((span) => {
    if (!served(span)) {
      return false;
    }

    for (let at = span.parentSpanId ? byId.get(span.parentSpanId) : undefined; at;) {
      if (served(at)) {
        return false;
      }

      at = at.parentSpanId ? byId.get(at.parentSpanId) : undefined;
    }

    return true;
  });
}

/** The nearest span above this one that ran in a service's own code, which called it. */
export function callerOf(spans: TraceSpan[], span: TraceSpan): TraceSpan | null {
  const byId = new Map(spans.map((one) => [one.spanId, one]));

  for (let at = span.parentSpanId ? byId.get(span.parentSpanId) : undefined; at;) {
    if (layerOfSpan(at) === "backend") {
      return at;
    }

    at = at.parentSpanId ? byId.get(at.parentSpanId) : undefined;
  }

  return null;
}

/** What is inside a span, said in its row: who called a statement, a method's file, or where it ran. */
function spanInside(spans: TraceSpan[], span: TraceSpan): string {
  const layer = layerOfSpan(span);
  const caller = layer === "database" || layer === "other" ? callerOf(spans, span) : null;
  const file = span.attributes["code.file.path"] ?? span.attributes["code.filepath"];
  const line = span.attributes["code.line.number"] ?? span.attributes["code.lineno"];

  if (caller) {
    return `from ${caller.name}`;
  }

  if (file) {
    return line ? `${file}:${line}` : file;
  }

  if (span.kind === "Server" && span.children > 0) {
    return `${span.service} · ${count(span.children, "call")} inside`;
  }

  return span.host ? `${span.service} on ${span.host}` : span.service;
}

/** A span as a leaf row, or for a service's request with calls under it, a row that goes inside it. */
function spanRow(spans: TraceSpan[], span: TraceSpan, name = span.name): Built {
  const inside = span.kind === "Server" && span.children > 0;

  return {
    key: span.spanId,
    name,
    inside: spanInside(spans, span),
    ms: timeOf(span),
    layer: layerOfSpan(span),
    goes: inside,
    spanId: span.spanId,
    opens: inside ? { kind: "inside", span } : null,
  };
}

/** The spans grouped by a name, such as the database each statement ran in. */
function grouped(spans: TraceSpan[], nameOf: (span: TraceSpan) => string): Map<string, TraceSpan[]> {
  const groups = new Map<string, TraceSpan[]>();

  for (const span of spans) {
    groups.set(nameOf(span), [...(groups.get(nameOf(span)) ?? []), span]);
  }

  return groups;
}

/** The click's layers, in the order a click lives them, each saying what it is made of. */
function layerRows(trace: Trace): Built[] {
  const split = trace.summary.split;

  if (!split) {
    return [];
  }

  const requests = servedRequests(trace.spans).length;
  const databases = grouped(
    layerSpans(trace.spans, "database").map((one) => one.span),
    databaseName,
  ).size;

  return layerTotals(split).map(({ layer, ms }) => ({
    key: layer,
    name: layerNames[layer],
    inside:
      layer === "backend" && requests > 0
        ? `own work in ${count(requests, "request")}`
        : layer === "database" && databases > 1
          ? `${count(split.statements, "statement")} in ${count(databases, "database")}`
          : layerDetail(split, layer),
    ms,
    layer,
    goes: true,
    spanId: null,
    opens: { kind: "layer", layer },
  }));
}

/** What a layer opens on: the pieces the browser measured, the requests, the databases, or the calls out. */
function inLayer(trace: Trace, layer: TimeLayer): Built[] {
  const split = trace.summary.split;
  const spans = trace.spans;
  const ofLayer = layerSpans(spans, layer).map((one) => one.span);
  const pieces = split ? layerPieces(split, layer).filter((piece) => piece.ms > 0) : [];

  if (pieces.length > 0) {
    return largestFirst(
      pieces.map((piece) => ({
        key: `piece:${piece.name}`,
        name: piece.name,
        inside: pieceInside[piece.name] ?? "",
        ms: piece.ms,
        layer,
        goes: false,
        spanId: null,
        opens: null,
      })),
    );
  }

  if (layer === "backend") {
    const served = servedRequests(spans);

    if (served.length > 0) {
      return largestFirst(
        served.map((span) => {
          const tree = callTree(spans, span.spanId);
          const targets = tree ? callTargets(tree).length : 0;

          return {
            key: span.spanId,
            name: span.name,
            inside: `${span.service} · ${count(targets, "target")} inside`,
            ms: timeOf(span),
            layer: "backend" as const,
            goes: true,
            spanId: span.spanId,
            opens: { kind: "inside" as const, span },
          };
        }),
      );
    }
  }

  if (layer === "database" || layer === "other") {
    const nameOf = layer === "database" ? databaseName : outsideName;

    return largestFirst(
      [...grouped(ofLayer, nameOf)].map(([name, group]): Built => {
        const first = group[0] as TraceSpan;

        if (layer === "other" && group.length === 1) {
          return { ...spanRow(spans, first, name), inside: `not traced · ${count(1, "call")}` };
        }

        return {
          key: `${layer === "database" ? "database" : "outside"}:${name}`,
          name,
          inside: layer === "database" ? count(group.length, "statement") : count(group.length, "call"),
          ms: group.reduce((sum, span) => sum + timeOf(span), 0),
          layer,
          goes: true,
          spanId: null,
          opens: { kind: "group", spans: group, where: whereOf(first) },
        };
      }),
    );
  }

  return largestFirst(ofLayer.map((span) => spanRow(spans, span)));
}

/** What a target is, said in its row. */
function targetInside(target: CallTarget, home: string): string {
  switch (target.kind) {
    case "code":
      return `${home} · ${count(target.calls, "span")}`;
    case "service":
      return `service · ${count(target.calls, "call")}`;
    case "database":
      return `database · ${count(target.calls, "statement")}`;
    case "outside":
      return `not traced · ${count(target.calls, "call")}`;
    case "network":
      return count(target.calls, "call");
  }
}

/** Inside a request: its time per target, a single call that goes no deeper being its span. */
function insideRows(trace: Trace, span: TraceSpan): Built[] {
  const tree = callTree(trace.spans, span.spanId);

  if (!tree) {
    return [];
  }

  return callTargets(tree).map((target): Built => {
    const name = target.kind === "code" ? "Own code" : target.name;
    const only = target.spans[0];

    if ((target.kind === "outside" || target.kind === "network") && target.calls === 1 && only) {
      return { ...spanRow(trace.spans, only, name), ms: target.ms, inside: targetInside(target, span.service) };
    }

    return {
      key: target.key,
      name,
      inside: targetInside(target, span.service),
      ms: target.ms,
      layer: target.layer,
      goes: true,
      spanId: null,
      opens: { kind: "target", target },
    };
  });
}

/** The step a row opens. */
function stepOf(
  trace: Trace,
  row: Built,
  opens: Opens,
  format: (ms: number) => string,
): { step: StepHead; rows: Built[] } {
  const split = trace.summary.split;
  const whole = split?.totalMs ?? 0;
  const of = split?.startsAt === "click" ? "the click" : "the request";
  const base = { key: row.key, title: row.name, layer: row.layer, ms: row.ms };

  switch (opens.kind) {
    case "layer":
      return {
        step: { ...base, sub: `${format(row.ms)} · ${percent(whole > 0 ? row.ms / whole : 0)} of ${of}` },
        rows: inLayer(trace, opens.layer),
      };
    case "inside":
      return {
        step: {
          ...base,
          ms: timeOf(opens.span),
          sub: `${format(timeOf(opens.span))} · whole request on ${opens.span.service}`,
        },
        rows: insideRows(trace, opens.span),
      };
    case "target":
      return {
        step: { ...base, sub: `${format(row.ms)}${opens.target.where ? ` · on ${opens.target.where}` : ""}` },
        rows: largestFirst(opens.target.spans.map((span) => spanRow(trace.spans, span))),
      };
    case "group":
      return {
        step: { ...base, sub: `${format(row.ms)}${opens.where ? ` · on ${opens.where}` : ""}` },
        rows: largestFirst(opens.spans.map((span) => spanRow(trace.spans, span))),
      };
  }
}

/** A row without what it opens, as the screen shows it. */
function shown(row: Built): StepRow {
  const { key, name, inside, ms, layer, goes, spanId } = row;

  return { key, name, inside, ms, layer, goes, spanId };
}

/**
 * The drill of a trace along a path of keys: the click's step, then a step for each key that opens one, ending on a
 * leaf when the last key is a row that goes no deeper. A key the trace no longer has ends the path there.
 *
 * @param trace - The trace, with its split.
 * @param path - The keys picked, the click's layer first.
 * @param format - How a duration is written.
 * @returns The steps, the leaf, and the part of the path that still leads somewhere.
 */
export function drill(trace: Trace, path: string[], format: (ms: number) => string): Drill {
  const split = trace.summary.split;
  const root = trace.spans.find((span) => !span.parentSpanId) ?? trace.spans[0];
  const total = split?.totalMs ?? trace.summary.durationMs;
  const first: StepHead = {
    key: "",
    title: split?.action ?? root?.name ?? "The request",
    sub: `${format(total)} · ${split?.startsAt === "click" ? "the click" : "the request"}`,
    layer: split?.startsAt === "click" || !root ? "browser" : layerOfSpan(root),
    ms: total,
  };
  const steps: Step[] = [];
  const kept: string[] = [];
  let at = { step: first, rows: layerRows(trace) };

  for (const key of path) {
    const row = at.rows.find((one) => one.key === key);

    steps.push({ ...at.step, rows: at.rows.map(shown), picked: row ? key : null });

    if (!row) {
      return { steps, leaf: null, path: kept };
    }

    kept.push(key);

    if (!row.opens) {
      const step = steps[steps.length - 1] as Step;

      return {
        steps,
        leaf: {
          row: shown(row),
          step,
          span: row.spanId ? (trace.spans.find((s) => s.spanId === row.spanId) ?? null) : null,
        },
        path: kept,
      };
    }

    at = stepOf(trace, row, row.opens, format);
  }

  steps.push({ ...at.step, rows: at.rows.map(shown), picked: null });

  return { steps, leaf: null, path: kept };
}

/**
 * A drill's path as the address writes it: each key encoded on its own, joined by slashes.
 *
 * @param path - The keys picked.
 * @returns The value of `drill`, or null for none.
 */
export function writeDrill(path: string[]): string | null {
  return path.length > 0 ? path.map(encodeURIComponent).join("/") : null;
}

/**
 * A drill's path read back from the address.
 *
 * @param value - As {@link writeDrill} writes it, or null.
 * @returns The keys picked; none for no value.
 */
export function readDrill(value: string | null): string[] {
  if (!value) {
    return [];
  }

  try {
    return value.split("/").map(decodeURIComponent);
  } catch {
    return [];
  }
}
