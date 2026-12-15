import type { AlertSeverity, TopologyCriticality, TopologyEdge, TopologyLineKind, TopologyNode } from "../api/types";

/** How a figure reads against its thresholds: fine, worth a look, or bad. */
export type FigureTone = "ok" | "warn" | "bad";

/**
 * A rate in calls per second, short enough for an edge's label.
 *
 * @param perSecond - The rate, or null when unknown.
 * @returns Such as `210/s`, `2.5/s`, `1.2k/s`, or `—`.
 */
export function formatRate(perSecond: number | null): string {
  if (perSecond === null) {
    return "—";
  }

  if (perSecond >= 1000) {
    return `${trim((perSecond / 1000).toFixed(1))}k/s`;
  }

  return `${perSecond >= 10 ? Math.round(perSecond) : trim(perSecond.toFixed(1))}/s`;
}

/**
 * A share of failed calls as a percentage, with one decimal below 10 %.
 *
 * @param ratio - The share, 0..1, or null.
 * @returns Such as `4.2%`, `0%`, `<0.1%`, or `—`.
 */
export function formatShare(ratio: number | null): string {
  if (ratio === null) {
    return "—";
  }

  if (ratio === 0) {
    return "0%";
  }

  if (ratio < 0.001) {
    return "<0.1%";
  }

  return ratio < 0.1 ? `${trim((ratio * 100).toFixed(1))}%` : `${Math.round(ratio * 100)}%`;
}

/**
 * A duration in milliseconds, in ms below a second and in seconds above.
 *
 * @param ms - The duration, or null.
 * @returns Such as `84ms`, `1.84s`, or `—`.
 */
export function formatMs(ms: number | null): string {
  if (ms === null) {
    return "—";
  }

  if (ms < 1000) {
    return `${Math.round(ms)}ms`;
  }

  return `${trim((ms / 1000).toFixed(ms < 10_000 ? 2 : 1))}s`;
}

/** A number's text without trailing zeros after its point. */
function trim(text: string): string {
  return text.includes(".") ? text.replace(/\.?0+$/, "") : text;
}

/**
 * How a share of failed calls reads: amber from 1 %, red from 5 %, as the server rates an edge (ADR 0043).
 *
 * @param ratio - The share, or null.
 * @returns The tone.
 */
export function shareTone(ratio: number | null): FigureTone {
  if (ratio === null || ratio < 0.01) {
    return "ok";
  }

  return ratio >= 0.05 ? "bad" : "warn";
}

/**
 * A kind of dependency in words, as the map and the dialog say it.
 *
 * @param kind - The kind.
 * @returns Such as "calls" or "runs on".
 */
export function kindWord(kind: TopologyLineKind): string {
  return kind === "runs-on" ? "runs on" : kind;
}

/**
 * A criticality in words, as its badge says it.
 *
 * @param criticality - The criticality, or null.
 * @returns Such as "Critical", or null for none.
 */
export function criticalityWord(criticality: TopologyCriticality | null | undefined): string | null {
  switch (criticality) {
    case "critical":
      return "Critical";
    case "normal":
      return "Normal";
    case "low":
      return "Low";
    default:
      return null;
  }
}

/**
 * The words on an edge: its rate, its share of errors when any failed, and "err" on a failing one, as the approved
 * map shows them. Runs-on edges have none; an agent's read and a check watching its service say so, and a declared
 * edge says its kind and "declared".
 *
 * @param edge - The edge.
 * @returns The label, or null for none.
 */
export function edgeLabel(edge: TopologyEdge): string | null {
  if (edge.source === "declared") {
    return `${kindWord(edge.kind)} · declared`;
  }

  if (edge.kind === "runs-on") {
    return null;
  }

  if (edge.kind === "reads" || edge.kind === "watches") {
    return edge.kind;
  }

  const errors = edge.errorRatio !== null && edge.errorRatio > 0 ? ` · ${formatShare(edge.errorRatio)}` : "";

  return `${formatRate(edge.callsPerSecond)}${errors}${edge.health === "failing" ? " err" : ""}`;
}

/**
 * An edge in a sentence, for its tooltip and for screen readers.
 *
 * @param edge - The edge.
 * @param from - The name of the block that depends.
 * @param to - The name of the block it depends on.
 * @returns Such as "orders-api calls orders-db: 140/s, 6.2% errors, p95 1.2s".
 */
export function edgeSentence(edge: TopologyEdge, from: string, to: string): string {
  if (edge.source === "declared") {
    const critical = criticalityWord(edge.criticality);
    const parts = [`${from} ${kindWord(edge.kind)} ${to}, declared by hand`];

    if (critical) {
      parts.push(`${critical.toLowerCase()}`);
    }

    if (edge.note) {
      parts.push(edge.note);
    }

    return parts.join(": ");
  }

  if (edge.kind === "runs-on") {
    return `${from} runs on ${to}`;
  }

  if (edge.kind === "reads") {
    return `${from} reads ${to}`;
  }

  if (edge.kind === "watches") {
    return `Uptime check ${from} watches ${to}`;
  }

  return `${from} calls ${to}: ${formatRate(edge.callsPerSecond)}, ${formatShare(edge.errorRatio)} errors, p95 ${formatMs(edge.p95Ms)}`;
}

/**
 * How long a quiet block has gone without calls (ADR 0074), up to the window's end: "quiet 40 min", "quiet 3 h", or
 * "quiet 2 days".
 *
 * @param node - The quiet block.
 * @param to - The window's end.
 * @returns The words, or "quiet" when it is not known when the block was last seen.
 */
export function quietFor(node: TopologyNode, to: string): string {
  const minutes = node.lastSeen ? Math.max(1, Math.round((Date.parse(to) - Date.parse(node.lastSeen)) / 60_000)) : NaN;

  if (Number.isNaN(minutes)) {
    return "quiet";
  }

  if (minutes < 60) {
    return `quiet ${minutes} min`;
  }

  const hours = Math.round(minutes / 60);

  if (hours < 24) {
    return `quiet ${hours} h`;
  }

  const days = Math.floor(hours / 24);

  return `quiet ${days} ${days === 1 ? "day" : "days"}`;
}

/**
 * The line of figures under a block's name: p95 and errors for a service, calls per second for a database, what runs
 * on a host, what an agent reads, "no telemetry" for a declared block, and how long a quiet one has gone without calls.
 *
 * @param node - The block.
 * @param related - How many blocks run on it, for a host, or how many it reads, for an agent.
 * @param to - The window's end, for how long a quiet block has gone without calls.
 * @returns The words and how they read.
 */
export function nodeFigures(node: TopologyNode, related = 0, to?: string): { text: string; tone: FigureTone } {
  const runsHere = related;

  if (node.quiet) {
    return { text: to ? quietFor(node, to) : "quiet", tone: "ok" };
  }

  if (node.declared) {
    return { text: "no telemetry", tone: "ok" };
  }

  // A block that stopped reporting has no figures to show; how long it has been silent is what matters (VEY-249).
  if (node.silentSince) {
    const end = to ? new Date(to).getTime() : Date.now();
    const minutes = Math.max(0, Math.round((end - new Date(node.silentSince).getTime()) / 60_000));

    return { text: minutes < 120 ? `silent ${minutes} min` : `silent ${Math.round(minutes / 60)} h`, tone: "bad" };
  }

  if (node.kind === "check") {
    switch (node.check) {
      case "down":
        return { text: "down", tone: "bad" };
      case "waiting":
        return { text: "waiting for its first run", tone: "warn" };
      case "paused":
        return { text: "paused", tone: "ok" };
      default:
        return { text: "up", tone: "ok" };
    }
  }

  if (node.kind === "agent") {
    return {
      text: related > 0 ? `reads ${related} ${related === 1 ? "database" : "databases"}` : "reads no database",
      tone: "ok",
    };
  }

  if (node.kind === "host") {
    return {
      text: runsHere > 0 ? `${runsHere} ${runsHere === 1 ? "block runs" : "blocks run"} here` : "host",
      tone: "ok",
    };
  }

  if (node.kind === "database") {
    return {
      text:
        node.callsPerSecond === null ? "no calls seen" : `${formatRate(node.callsPerSecond).replace("/s", "")} calls/s`,
      tone: shareTone(node.errorRatio),
    };
  }

  if (node.p95Ms === null && node.errorRatio === null) {
    return { text: node.callsPerSecond === null ? "no calls seen" : formatRate(node.callsPerSecond), tone: "ok" };
  }

  // A browser app's pages are not timed as requests, so its line is its rate and its errors.
  if (node.p95Ms === null) {
    return {
      text: `${formatRate(node.callsPerSecond)} · ${formatShare(node.errorRatio)}`,
      tone: shareTone(node.errorRatio),
    };
  }

  return { text: `p95 ${formatMs(node.p95Ms)} · ${formatShare(node.errorRatio)}`, tone: shareTone(node.errorRatio) };
}

/**
 * The open alerts of a block in words, by its worst state.
 *
 * @param node - The block.
 * @returns Such as "1 critical" or "2 warnings", or null when none is open.
 */
export function alertWords(node: TopologyNode): string | null {
  if (node.alerts === 0 || node.state === "ok") {
    return null;
  }

  if (node.state === "critical") {
    return `${node.alerts} critical`;
  }

  return `${node.alerts} ${node.alerts === 1 ? "warning" : "warnings"}`;
}

/**
 * The class of an alert level on the map: red critical, amber warning, blue advice (ADR 0061).
 *
 * @param severity - The level.
 * @returns `critical`, `warning`, or `advice`.
 */
export function levelClass(severity: AlertSeverity): "critical" | "warning" | "advice" {
  switch (severity) {
    case "Critical":
      return "critical";
    case "Warning":
      return "warning";
    case "Advice":
      return "advice";
  }
}

/**
 * A block in a sentence for screen readers: its name, kind, state, and figures.
 *
 * @param node - The block.
 * @returns The words.
 */
export function nodeSentence(node: TopologyNode): string {
  const health = node.quiet
    ? "quiet: no calls in this window"
    : node.silentSince
      ? "stopped reporting"
      : (alertWords(node) ?? "healthy");
  const parts = [node.name, node.label, node.declared ? "no telemetry" : health];
  const critical = criticalityWord(node.criticality);

  if (critical) {
    parts.push(`${critical.toLowerCase()} criticality`);
  }

  if (node.pinned) {
    parts.push("pinned");
  }

  if (node.callsPerSecond !== null) {
    parts.push(`${formatRate(node.callsPerSecond)} calls`);
  }

  if (node.errorRatio !== null) {
    parts.push(`${formatShare(node.errorRatio)} errors`);
  }

  if (node.p95Ms !== null) {
    parts.push(`p95 ${formatMs(node.p95Ms)}`);
  }

  return parts.join(", ");
}

/**
 * About how wide a line of text is drawn in the app's type, to size the pills on the map without measuring.
 *
 * @param text - The text.
 * @param size - The font size in pixels.
 * @returns The width in pixels.
 */
export function textWidth(text: string, size: number): number {
  let width = 0;

  for (const character of text) {
    if (" .,:·|()'".includes(character)) {
      width += 0.28;
    } else if ("iljtfr".includes(character)) {
      width += 0.32;
    } else if ("mwMW%".includes(character)) {
      width += 0.82;
    } else if (/[0-9]/.test(character)) {
      width += 0.56;
    } else if (/[A-Z]/.test(character)) {
      width += 0.64;
    } else {
      width += 0.54;
    }
  }

  return width * size;
}

/**
 * A name cut to fit a card, with an ellipsis; the whole name stays in the block's label.
 *
 * @param name - The name.
 * @param room - The width it may take, in pixels.
 * @param size - Its font size.
 * @returns The name, cut when it does not fit.
 */
export function fitName(name: string, room: number, size: number): string {
  if (textWidth(name, size) <= room) {
    return name;
  }

  let cut = name;

  while (cut.length > 1 && textWidth(`${cut}…`, size) > room) {
    cut = cut.slice(0, -1);
  }

  return `${cut}…`;
}
