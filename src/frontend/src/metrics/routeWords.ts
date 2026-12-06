import type { RouteFigures, RouteTime, TimePart } from "../api/client";
import { formatMs } from "../ui/instruments";
import { formatShare } from "./metricFormat";

/** How much slower than usual a p95 must be to be called slower: half as slow again. */
const slowerBy = 1.5;

/** The share of 5xx answers from which a route's errors are worth a sentence, as the figure turns red. */
const errorsFrom = 0.01;

/**
 * What one part of a route's time is, as people say it.
 *
 * @param part - The part.
 * @param service - The route's own service, for its own time.
 * @returns For example `payments-api · POST /charges`, `orders-api's own code`, or `everything else`.
 */
export function partName(part: TimePart, service: string): string {
  switch (part.kind) {
    case "service":
      return part.service ? `${part.service} · ${part.target}` : part.target;
    case "own":
      return `${service}'s own code`;
    case "others":
      return "Everything else";
    default:
      return part.target;
  }
}

/**
 * The second line of a part: how often a request calls it.
 *
 * @param part - The part.
 * @returns For example `12 calls per request`, `between calls`, or `6 kinds of call`.
 */
export function partDetail(part: TimePart): string {
  if (part.kind === "own") {
    return "between calls";
  }

  if (part.kind === "others") {
    return `${part.targets} ${part.targets === 1 ? "kind" : "kinds"} of call`;
  }

  const calls = Number(part.callsPerRequest.toFixed(part.callsPerRequest < 10 ? 1 : 0));

  return `${calls} ${calls === 1 ? "call" : "calls"} per request`;
}

/**
 * The part that grew most against the period before, when one grew enough to explain a slower route: by at least
 * 50 ms and half its usual time.
 *
 * @param time - Where the route's time goes.
 * @returns The part and how much longer it takes, or null.
 */
export function grownPart(time: RouteTime | null): { part: TimePart; moreMs: number } | null {
  let found: { part: TimePart; moreMs: number } | null = null;

  for (const part of time?.parts ?? []) {
    const usual = part.usualMsPerRequest ?? 0;
    const more = part.msPerRequest - usual;

    if (more >= Math.max(50, usual * 0.5) && (found === null || more > found.moreMs)) {
      found = { part, moreMs: more };
    }
  }

  return found;
}

/**
 * How many times one figure is another, in words.
 *
 * @param ratio - The ratio, 1.5 or more.
 * @returns For example `twice` or `three times`.
 */
function timesWords(ratio: number): string {
  if (ratio < 1.95) {
    return `${ratio.toFixed(1)} times`;
  }

  const whole = Math.round(ratio);
  const small: Record<number, string> = { 2: "twice", 3: "three times", 4: "four times", 5: "five times" };

  return small[whole] ?? `${whole} times`;
}

/**
 * A route's own sentence (ADR 0058): how fast it answers against usual, its errors when they matter, and where the
 * new time goes when one part grew.
 *
 * @param name - The route, as `POST /orders`.
 * @param service - Its service.
 * @param figures - Its figures from the request-duration metrics; null when the service sends none.
 * @param time - Where its time goes, from its traces; null while it is read or when nothing was traced.
 * @returns The sentence.
 */
export function routeSentence(
  name: string,
  service: string,
  figures: RouteFigures | null,
  time: RouteTime | null,
): string {
  const words: string[] = [];
  const row = figures?.row;

  if (row && row.p95Ms !== null) {
    const p95 = formatMs(row.p95Ms);
    const usual = row.usualP95Ms;

    if (usual !== null && usual > 0 && row.p95Ms >= usual * slowerBy) {
      words.push(
        `${name} answers in ${p95} at the 95th percentile, ${timesWords(row.p95Ms / usual)} its usual ${formatMs(usual)}.`,
      );
    } else {
      words.push(`${name} answers in ${p95} at the 95th percentile${usual === null ? "" : ", as usual"}.`);
    }
  } else if (time?.averageMs !== null && time?.averageMs !== undefined) {
    words.push(
      `${name}'s traced requests take ${formatMs(time.averageMs)} on average` +
        (time.usualAverageMs === null ? "." : `, against ${formatMs(time.usualAverageMs)} before.`),
    );
  } else {
    words.push(`${name} answered no request in this range.`);
  }

  if (row && row.errorRatio !== null && row.errorRatio >= errorsFrom) {
    words.push(
      `${formatShare(row.errorRatio)} of its requests fail with a 5xx answer` +
        (figures?.usualErrorRatio === null || figures?.usualErrorRatio === undefined
          ? "."
          : `, against ${formatShare(figures.usualErrorRatio)} usually.`),
    );
  }

  const grown = grownPart(time);

  if (grown) {
    words.push(
      grown.part.kind === "own"
        ? `Each request spends about ${formatMs(grown.moreMs)} more in ${service}'s own code.`
        : `Each request waits about ${formatMs(grown.moreMs)} longer on ${partName(grown.part, service)}.`,
    );
  }

  return words.join(" ");
}

/** The fourth figure of a route: the share of a request's time spent waiting on what it calls most. */
export interface WaitingFigure {
  /** The figure's name, as `Waiting on payments-api`. */
  label: string;
  /** The share of the average request now. */
  share: number | null;
  /** The share in the period before. */
  usual: number | null;
}

/**
 * The share of a request's time spent on the part it waits on most, other than its own code.
 *
 * @param time - Where the route's time goes.
 * @returns The figure, or null when the route calls nothing.
 */
export function waitingFigure(time: RouteTime | null): WaitingFigure | null {
  const part = time?.parts.find((one) => one.kind !== "own" && one.kind !== "others");

  if (!time || !part) {
    return null;
  }

  const name = part.kind === "service" && part.service ? part.service : part.target;

  return {
    label: `Waiting on ${name}`,
    share: time.averageMs ? part.msPerRequest / time.averageMs : null,
    usual: time.usualAverageMs && part.usualMsPerRequest !== null ? part.usualMsPerRequest / time.usualAverageMs : null,
  };
}

/**
 * Requests per minute, short, as the route figures and tables show them.
 *
 * @param perMinute - Requests per minute, or null.
 * @returns For example `1.2k`, `610`, or `0.4`; a dash for none.
 */
export function formatPerMinute(perMinute: number | null): string {
  if (perMinute === null) {
    return "—";
  }

  if (perMinute >= 1000) {
    return `${Number((perMinute / 1000).toFixed(1))}k`;
  }

  return perMinute >= 10 ? String(Math.round(perMinute)) : String(Number(perMinute.toFixed(1)));
}
