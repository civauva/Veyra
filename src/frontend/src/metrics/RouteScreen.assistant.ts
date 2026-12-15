import type { RouteFigures } from "../api/client";
import type { AssistantEntry, PageReading } from "../assistant/entry";
import { formatMs } from "../ui/instruments";
import { formatShare } from "./metricFormat";

/** What a route's screen holds, which its Assistant entry reads (ADR 0071). */
export interface RoutePage {
  /** The service the route belongs to. */
  service: string;
  /** The route's key, as its page heads it, such as `POST /orders`. */
  route: string;
  /** Its figures, as the server read them. */
  figures: RouteFigures;
}

/** The share of 5xx answers from which the Errors tile turns red, as the screen draws it. */
const serverErrorRed = 0.01;

/** How much slower than usual the p95 is before the tile turns amber, as the screen draws it. */
const slowerBy = 1.5;

/** Where the guide is, for "More about this page". */
const guide = "https://github.com/civauva/Veyra/blob/main/docs/integrations/traces.md";

/**
 * How one route stands, on its tiles' own scales: red from 1% of answers failing on the server, amber when its p95 is
 * half as slow again as in the period before.
 *
 * @param page - The route and its figures.
 * @returns The line, and the figures to start at when one needs a look.
 */
export function readRoute(page: RoutePage): PageReading {
  const { row } = page.figures;

  if (row.errorRatio !== null && row.errorRatio >= serverErrorRed) {
    return {
      verdict: {
        headline: `${formatShare(row.errorRatio)} errors.`,
        text: `${page.route} answers with a 5xx too often; the tile turns red from 1%.`,
        tone: "bad",
      },
      start: "figures",
    };
  }

  if (row.p95Ms !== null && row.usualP95Ms !== null && row.usualP95Ms > 0 && row.p95Ms >= row.usualP95Ms * slowerBy) {
    return {
      verdict: {
        headline: "Slower than usual.",
        text: `Its p95 is ${formatMs(row.p95Ms)}, against ${formatMs(row.usualP95Ms)} in the period before.`,
        tone: "warn",
      },
      start: "figures",
    };
  }

  return {
    verdict: {
      headline: "Answers as usual.",
      text: row.requests === 0 ? "No request in the range." : "Its errors and its p95 are within their tiles' scales.",
      tone: row.requests === 0 ? "none" : "ok",
    },
  };
}

/**
 * The Assistant's entry for a route of a service (ADR 0071): how fast it answers and how often it fails against usual,
 * and in Advanced every request and where its time goes.
 */
export const routeAssistant: AssistantEntry<RoutePage> = {
  route: "service-route",
  name: "Route",
  purpose: "One route of a service: how fast it answers and how often it fails against usual, and where its time goes.",
  question: (page) => `Is ${page.route} of ${page.service} answering as usual?`,
  parts: [
    {
      id: "state",
      icon: "state",
      title: "The route",
      says: "Its method and template, marked Slower when its p95 rose by half. All routes leads back to the list.",
    },
    {
      id: "sentence",
      icon: "text",
      title: "In a sentence",
      says: "How it answered over the range against the period before, and what its time waits on.",
    },
    {
      id: "figures",
      icon: "figures",
      title: "Calls, errors, p95, waiting",
      says: "Each against usual. In Simple each opens the route's traces, the failed or the slowest first; in Advanced what it sums up: the requests, the failed ones, the dots, or where the time goes.",
    },
    {
      id: "dots",
      icon: "chart",
      title: "Each request",
      says: "Each request as a dot by when it started and how long it took. A dot opens its trace; a box lists the requests in it.",
      advanced: true,
    },
    {
      id: "time",
      icon: "chart",
      title: "Where the time goes",
      says: "An average request's time per service, host, statement, and its own code, against usual. A bar opens what it called.",
      advanced: true,
    },
    {
      id: "requests",
      icon: "table",
      title: "Slowest requests",
      says: "The slowest, failed, or newest requests, sorted on the server. A row opens its trace.",
      advanced: true,
    },
  ],
  read: readRoute,
  more: {
    flow: [
      "The service's HTTP server metrics and traces",
      "Veyra stores them",
      "The server compares the range with the period before",
    ],
    terms: [
      { term: "p95", meaning: "95 of every 100 requests took this long or less." },
      { term: "Usual", meaning: "The same figure in the period of equal length before the range." },
      { term: "N+1", meaning: "A statement one request ran ten times or more." },
    ],
    guide,
  },
};
