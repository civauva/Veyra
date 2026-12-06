import { formatDuration } from "../alerts/alertFormat";
import { ruleGuidance } from "../alerts/ruleGuidance";
import { alertTitle, formatMeasure, formatThreshold, ruleName, type Subject } from "../alerts/ruleWords";
import type { BlockKind, ChartLine, IncidentContext, IncidentSummary, IncidentThing } from "../api/types";
import { readThingId } from "../things/thingId";

/*
 * An incident in the shape of a thing's page (ADR 0058): its row, its strip of what is in it with the likely cause
 * first, and the one part open under the strip, which the address names.
 */

/** The part of an incident's page that is open under its strip. */
export type IncidentPart = { kind: "now" } | { kind: "timeline" } | { kind: "thing"; thing: IncidentThing };

/** The kinds of thing an incident's strip can hold, as its address names them. */
const thingKinds = new Set(["service", "host", "database", "container", "check"]);

/**
 * The name a thing's page addresses it by: a container's host and name, a check's id, any other thing's block name.
 *
 * @param thing - The thing.
 * @returns The name.
 */
export function addressName(thing: IncidentThing): string {
  return (thing.id ? readThingId(thing.id)?.name : null) ?? thing.name;
}

/**
 * What tells a thing of an incident from the others: its id, or its leading alert when it has no page. Two containers
 * of one name on two hosts are two things, so the kind and name are not enough.
 *
 * @param thing - The thing.
 * @returns The key.
 */
export function thingKey(thing: IncidentThing): string {
  return thing.id ?? thing.alertId;
}

/**
 * Whether a chart is about a thing: its block's kind and name, and for a container the host as well.
 *
 * @param chart - The chart.
 * @param thing - The thing.
 * @returns True when the chart is the thing's.
 */
function chartIsOf(chart: IncidentContext["charts"][number], thing: IncidentThing): boolean {
  if (chart.block.kind !== thing.kind || chart.block.name !== thing.name) {
    return false;
  }

  return (
    thing.kind !== "container" ||
    addressName(thing) === (chart.block.part ? `${chart.block.part}/${chart.block.name}` : chart.block.name)
  );
}

/**
 * Where a part of an incident's page is.
 *
 * @param id - The incident's id.
 * @param part - The part: none for Now, `timeline`, or a thing of its strip.
 * @returns For example `/incidents/inc-42`, `/incidents/inc-42/timeline`, or
 *   `/incidents/inc-42/database/microsoft.sql_server%20sql-01`.
 */
export function incidentPath(id: string, part?: "timeline" | IncidentThing): string {
  const base = `/incidents/${encodeURIComponent(id)}`;

  if (!part) {
    return base;
  }

  return part === "timeline" ? `${base}/timeline` : `${base}/${part.kind}/${encodeURIComponent(addressName(part))}`;
}

/** How long before an incident opened, and after it resolved, its own stretch reaches, as its context reads it. */
const stretch = { before: 30 * 60_000, after: 10 * 60_000 };

/**
 * The time a link inside an incident carries (ADR 0058). The address's range when it names one; for a resolved
 * incident without one, the incident's own stretch, from 30 minutes before it opened to 10 minutes after it resolved,
 * as its context reads it, so its things show the incident rather than the last day. An open incident goes on now, so
 * the shared range shows it.
 *
 * @param summary - The incident's summary; null until read.
 * @param params - The open page's query.
 * @returns The query to carry the time from, for `carryTime`.
 */
export function incidentTime(summary: IncidentSummary | null, params: URLSearchParams): URLSearchParams {
  const named = ["range", "from", "to"].some((key) => params.has(key));

  if (named || !summary?.resolvedAt) {
    return params;
  }

  return new URLSearchParams({
    from: new Date(Date.parse(summary.openedAt) - stretch.before).toISOString(),
    to: new Date(Date.parse(summary.resolvedAt) + stretch.after).toISOString(),
  });
}

/**
 * The part an address opens.
 *
 * @param summary - The incident's summary; null until read.
 * @param part - The address's part: none, `now`, `timeline`, or a kind of thing.
 * @param name - For a thing, the name its page addresses it by.
 * @returns That part; Now for an address that names none the incident holds.
 */
export function openIncidentPart(
  summary: IncidentSummary | null,
  part: string | undefined,
  name: string | undefined,
): IncidentPart {
  if (part === "timeline") {
    return { kind: "timeline" };
  }

  const thing =
    part && thingKinds.has(part)
      ? summary?.things.find((one) => one.kind === part && addressName(one) === name)
      : undefined;

  return thing ? { kind: "thing", thing } : { kind: "now" };
}

/**
 * A thing of an incident as alert words name what an alert is about.
 *
 * @param thing - The thing.
 * @returns Its subject; a container with its host as its part.
 */
export function thingSubject(thing: IncidentThing): Subject {
  const host = thing.kind === "container" ? addressName(thing).split("/")[0] : undefined;

  return {
    kind: thing.kind as BlockKind,
    name: thing.name,
    part: host && host !== thing.name ? host : null,
  };
}

/**
 * What a thing's leading alert says.
 *
 * @param thing - The thing.
 * @returns For example `SQL Server sql-01: 14 sessions are blocked`.
 */
export function thingHeadline(thing: IncidentThing): string {
  return alertTitle(thing.rule, thingSubject(thing), thing.value, thing.alerts === 0);
}

/**
 * Names in a list, the way people say them: `a`, `a and b`, `a, b, and c`.
 *
 * @param names - The names.
 * @returns The list.
 */
export function listWords(names: string[]): string {
  if (names.length <= 2) {
    return names.join(" and ");
  }

  return `${names.slice(0, -1).join(", ")}, and ${names.at(-1) ?? ""}`;
}

/**
 * The one line of an incident's row: its effect, what the people it serves feel, against what it should be. That is
 * the worst thing that depends on the cause, or the cause when nothing does; once resolved, how long it lasted. The
 * title above already says the headline, so the line gives the figure and its threshold.
 *
 * @param summary - The incident's summary.
 * @returns For example `orders-api: latency p95 2.8 s, threshold 1 s`.
 */
export function effectLine(summary: IncidentSummary): string {
  if (summary.state === "resolved" && summary.resolvedAt) {
    return `Resolved after ${formatDuration(Date.parse(summary.resolvedAt) - Date.parse(summary.openedAt))}`;
  }

  const felt = summary.things.find((thing) => !thing.cause && thing.via !== null && thing.alerts > 0);
  const shown = felt ?? summary.things[0];

  return shown
    ? `${shown.label}: ${ruleName(shown.rule).toLowerCase()} ${formatMeasure(shown.rule, shown.value)}, threshold ${formatThreshold(shown.rule, shown.threshold)}`
    : summary.title;
}

/**
 * How a thing depends on the likely cause, in words.
 *
 * @param thing - The thing.
 * @param cause - The likely cause.
 * @returns For example `calls sql-01`, `runs on web-01`, or `opened soon after`.
 */
export function viaWords(thing: IncidentThing, cause: IncidentThing): string {
  switch (thing.via) {
    case "runs-on":
      return `runs on ${cause.label}`;
    case "calls":
      return `calls ${cause.label}`;
    case "through":
      return `depends on ${cause.label} through another`;
    default:
      return "opened soon after";
  }
}

/**
 * Now's one sentence: what spreads where, and what ends it (ADR 0058).
 *
 * @param summary - The incident's summary.
 * @returns For example "sql-01 blocks: 14 sessions are blocked. orders-api and billing-api call it, so they suffer
 *   too. Ending it on sql-01 ends the incident: …".
 */
export function spreadSentence(summary: IncidentSummary): string {
  const [cause, ...rest] = summary.things;

  if (!cause) {
    return "None of this incident's alerts is about something you see.";
  }

  if (summary.state === "resolved") {
    return `It is over: every alert of ${listWords(summary.things.map((thing) => thing.label))} resolved.`;
  }

  const headline = `${thingHeadline(cause)}.`;
  const dependents = rest.filter((thing) => thing.via !== null);
  const others = rest.filter((thing) => thing.via === null);
  const spread =
    dependents.length > 0
      ? ` ${listWords(dependents.map((thing) => thing.label))} ${dependents.length === 1 ? "depends" : "depend"} on it, so ${dependents.length === 1 ? "it suffers" : "they suffer"} too.`
      : "";
  const alongside =
    others.length > 0
      ? ` ${listWords(others.map((thing) => thing.label))} ${others.length === 1 ? "is" : "are"} related and opened soon after.`
      : "";
  const step = ruleGuidance({ rule: cause.rule, block: { ...thingSubject(cause), id: "" } })?.steps[0]?.text;
  const ends =
    rest.length > 0
      ? ` Fixing ${cause.label} first should end the incident${step ? `: ${lowerFirst(step)}` : "."}`
      : step
        ? ` To end it: ${lowerFirst(step)}`
        : "";

  return `${headline}${spread}${alongside}${ends}`;
}

/** A sentence's first letter in lower case, to follow a colon; names that start with a capital stay as they are. */
function lowerFirst(text: string): string {
  const [first = "", second = ""] = text;

  return second === second.toLowerCase() ? `${first.toLowerCase()}${text.slice(1)}` : text;
}

/** One line of the chart of the things together. */
export interface TogetherLine {
  /** The thing it is about. */
  thing: IncidentThing;
  /** What it measures, such as `Error rate`. */
  title: string;
  /** The line, each value its share of the line's own highest point, from 0 to 1. */
  line: ChartLine;
}

/**
 * The chart of the things together (ADR 0058): the first chart of each thing around the incident, each scaled to its own
 * highest point, so lines of different units share one axis and show when each rose.
 *
 * @param summary - The incident's summary, whose order the lines keep.
 * @param context - What surrounds the incident, with the charts of its blocks; null until read.
 * @returns The lines; none until the context arrives, or when no thing has a chart.
 */
export function togetherLines(summary: IncidentSummary, context: IncidentContext | null): TogetherLine[] {
  if (!context) {
    return [];
  }

  return summary.things.flatMap((thing): TogetherLine[] => {
    const chart = context.charts.find((one) => chartIsOf(one, thing));
    const line = chart?.lines[0];

    if (!chart || !line) {
      return [];
    }

    const peak = Math.max(0, ...line.points.map((point) => point.value ?? 0));

    if (peak <= 0) {
      return [];
    }

    const scaled = line.points.map((point) => ({
      at: point.at,
      value: point.value === null ? null : point.value / peak,
    }));

    return [
      {
        thing,
        title: chart.title,
        line: {
          label: `${thing.label} ${chart.title.toLowerCase()}`,
          latest: line.latest === null ? null : line.latest / peak,
          points: scaled,
        },
      },
    ];
  });
}
