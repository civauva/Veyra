import type { TimeLayer, TraceSpan } from "../api/types";

/**
 * Going inside a request (ADR 0086): the calls under one span as a tree, each with its own time, and the same time
 * added up per target: the service's own code, the services it called, each database, and the calls Veyra cannot see
 * into. Read from the trace's spans alone, so it needs nothing more from the server.
 */

/** One call under the span gone into. */
export interface CallNode {
  /** The span. */
  span: TraceSpan;
  /** Its time: its duration, or for a folded row the runs' time together. */
  ms: number;
  /** The time it spent in its own code: its time minus the time its children covered. */
  ownMs: number;
  /** Its layer. */
  layer: TimeLayer;
  /** The calls it made, in the order they started. */
  children: CallNode[];
}

/** What a target is. */
export type CallTargetKind = "code" | "service" | "database" | "outside" | "network";

/** The time of one target under the span gone into. */
export interface CallTarget {
  /** A key unique among the targets. */
  key: string;
  /** Its name: a service, a database, or a host. */
  name: string;
  /** What it is. */
  kind: CallTargetKind;
  /** Where it runs, such as a database's server, or null when the spans do not say. */
  where: string | null;
  /** The layer it is drawn in. */
  layer: TimeLayer;
  /** How many calls of it there were: spans, or for a folded row its runs. */
  calls: number;
  /** Its time in total, in milliseconds. */
  ms: number;
  /** Its share of the span gone into, 0 to 1. */
  share: number;
  /** Its spans, the longest first. */
  spans: TraceSpan[];
}

/** The layer of a span: as the server drew it, or from its kind for a server older than ADR 0086. */
export function layerOfSpan(span: TraceSpan): TimeLayer {
  if (span.layer) {
    return span.layer;
  }

  if (span.attributes["db.system"] || span.attributes["db.system.name"]) {
    return "database";
  }

  return span.kind === "Client" || span.kind === "Producer" ? "other" : "backend";
}

/** The time a span stands for. */
function timeOf(span: TraceSpan): number {
  return span.fold ? span.fold.totalMs : span.durationMs;
}

/** How long the intervals cover together, each cut to the window. */
function covered(intervals: Array<[number, number]>, from: number, to: number): number {
  const cut = intervals
    .map(([start, end]): [number, number] => [Math.max(start, from), Math.min(end, to)])
    .filter(([start, end]) => end > start)
    .sort((a, b) => a[0] - b[0]);
  let total = 0;
  let reach = from;

  for (const [start, end] of cut) {
    if (end > reach) {
      total += end - Math.max(start, reach);
      reach = end;
    }
  }

  return total;
}

/** The calls under a span as a tree, or null when the trace has no such span. */
export function callTree(spans: TraceSpan[], spanId: string): CallNode | null {
  const byParent = new Map<string, TraceSpan[]>();

  for (const span of spans) {
    if (span.parentSpanId) {
      byParent.set(span.parentSpanId, [...(byParent.get(span.parentSpanId) ?? []), span]);
    }
  }

  const build = (span: TraceSpan): CallNode => {
    const start = Date.parse(span.start);
    const ms = timeOf(span);
    const children = (byParent.get(span.spanId) ?? [])
      .slice()
      .sort((a, b) => Date.parse(a.start) - Date.parse(b.start) || a.spanId.localeCompare(b.spanId))
      .map(build);
    const busy = covered(
      children.map((child): [number, number] => {
        const from = Date.parse(child.span.start);

        return [from, from + child.ms];
      }),
      start,
      start + ms,
    );

    return { span, ms, ownMs: Math.max(0, ms - busy), layer: layerOfSpan(span), children };
  };
  const root = spans.find((span) => span.spanId === spanId);

  return root ? build(root) : null;
}

/** Every call of a tree, the tree's own span first. */
export function callsOf(tree: CallNode): CallNode[] {
  return [tree, ...tree.children.flatMap(callsOf)];
}

/** Where a database or a host runs, from the span's attributes, or null when the span does not say. */
export function whereOf(span: TraceSpan): string | null {
  return span.attributes["server.address"] ?? span.host ?? null;
}

/** The name of a call Veyra cannot see into, the way the server names it in the split. */
export function outsideName(span: TraceSpan): string {
  const named =
    span.attributes["peer.service"] ??
    span.attributes["messaging.destination.name"] ??
    span.attributes["server.address"];

  if (named) {
    return named;
  }

  const url = span.attributes["url.full"] ?? span.attributes["http.url"];

  if (url) {
    try {
      return new URL(url).host;
    } catch {
      return span.name;
    }
  }

  return span.name;
}

/** The database a statement ran in, by the most specific name its span gives. */
export function databaseName(span: TraceSpan): string {
  return (
    span.attributes["db.namespace"] ??
    span.attributes["db.name"] ??
    span.attributes["db.system.name"] ??
    span.attributes["db.system"] ??
    "database"
  );
}

/** The target a call's own time goes to. */
function targetOf(node: CallNode, home: string): Pick<CallTarget, "key" | "name" | "kind" | "where" | "layer"> {
  const { span, layer } = node;

  if (layer === "database") {
    const name = databaseName(span);

    return { key: `database:${name}`, name, kind: "database", where: whereOf(span), layer };
  }

  if (layer === "other") {
    const name = outsideName(span);

    return { key: `outside:${name}`, name, kind: "outside", where: null, layer };
  }

  if (layer === "network") {
    return { key: "network", name: "Network between services", kind: "network", where: null, layer };
  }

  return span.service === home
    ? { key: `code:${home}`, name: home, kind: "code", where: span.host, layer: "backend" }
    : { key: `service:${span.service}`, name: span.service, kind: "service", where: span.host, layer: "backend" };
}

/**
 * The time under a span added up per target, the largest first. A service counts its own time; a database or a call
 * Veyra cannot see into counts its whole time, its children being its own details. A target with no time is left out,
 * but for a database, whose statements are worth seeing even when quick.
 */
export function callTargets(tree: CallNode): CallTarget[] {
  const home = tree.span.service;
  const found = new Map<string, CallTarget>();
  const add = (node: CallNode) => {
    const target = targetOf(node, home);
    const whole = target.kind === "database" || target.kind === "outside";
    const one = found.get(target.key) ?? { ...target, calls: 0, ms: 0, share: 0, spans: [] };

    one.ms += whole ? node.ms : node.ownMs;
    one.calls += node.span.fold ? node.span.fold.count : 1;
    one.spans.push(node.span);
    found.set(target.key, one);

    if (!whole) {
      node.children.forEach(add);
    }
  };

  add(tree);

  return [...found.values()]
    .filter((target) => target.ms > 0 || target.kind === "database")
    .map((target) => ({
      ...target,
      share: tree.ms > 0 ? target.ms / tree.ms : 0,
      spans: target.spans.slice().sort((a, b) => timeOf(b) - timeOf(a)),
    }))
    .sort((a, b) => b.ms - a.ms || a.name.localeCompare(b.name));
}

/** The spans from the request's own span down to the one given, both included; empty when it is not under it. */
export function pathTo(spans: TraceSpan[], fromId: string, toId: string): TraceSpan[] {
  const byId = new Map(spans.map((span) => [span.spanId, span]));
  const path: TraceSpan[] = [];
  let at = byId.get(toId);

  while (at) {
    path.unshift(at);

    if (at.spanId === fromId) {
      return path;
    }

    at = at.parentSpanId ? byId.get(at.parentSpanId) : undefined;
  }

  return [];
}

/** The endpoint a click or a call reached: the first span a server sent, or the trace's root when none did. */
export function endpointOf(spans: TraceSpan[]): TraceSpan | null {
  const served = spans
    .filter((span) => span.kind === "Server" && layerOfSpan(span) === "backend")
    .sort((a, b) => a.depth - b.depth || Date.parse(a.start) - Date.parse(b.start));

  return served[0] ?? spans.find((span) => !span.parentSpanId) ?? null;
}

/** The sentence that opens a span gone into, with the largest target to colour. */
export interface InsideSentence {
  /** The words before the largest target. */
  lead: string;
  /** The largest target, or null when the span has no time to split. */
  target: CallTarget | null;
  /** The words after it. */
  rest: string;
}

/** The nearest span above this one, in the tree, that ran in the home service's own code. */
function callerOf(tree: CallNode, spanId: string): TraceSpan | null {
  const walk = (node: CallNode, above: TraceSpan | null): TraceSpan | null | undefined => {
    if (node.span.spanId === spanId) {
      return above;
    }

    const next = node.span.service === tree.span.service && node.layer === "backend" ? node.span : above;

    for (const child of node.children) {
      const found = walk(child, next);

      if (found !== undefined) {
        return found;
      }
    }

    return undefined;
  };

  return walk(tree, null) ?? null;
}

/** Says what took the most inside a span, who called it, and what the databases took together. */
export function insideSentence(tree: CallNode, targets: CallTarget[], format: (ms: number) => string): InsideSentence {
  const largest = targets[0];

  if (!largest || tree.ms <= 0) {
    return { lead: `${tree.span.name} took ${format(tree.ms)}.`, target: null, rest: "" };
  }

  const percent = `${Math.round(largest.share * 100)}%`;
  const longest = largest.spans[0];
  const caller = longest && largest.kind !== "code" ? callerOf(tree, longest.spanId) : null;
  const databases = targets.filter((target) => target.kind === "database");
  const databaseMs = databases.reduce((sum, target) => sum + target.ms, 0);
  const statements = databases.reduce((sum, target) => sum + target.calls, 0);
  const said =
    largest.kind === "database"
      ? ""
      : databases.length > 1
        ? ` The databases took ${format(databaseMs)} together, in ${statements} statements.`
        : databases.length === 1 && databases[0]
          ? ` The database took ${format(databaseMs)}, in ${statements === 1 ? "1 statement" : `${statements} statements`}.`
          : "";
  const what = largest.kind === "code" ? `'s own code` : "";

  return {
    lead: `Inside ${tree.span.name} (${format(tree.ms)}), `,
    target: largest,
    rest:
      `${what} took the most: ${format(largest.ms)}, ${percent}` +
      `${caller && caller.spanId !== tree.span.spanId ? `, called from ${caller.name}` : ""}.${said}`,
  };
}
