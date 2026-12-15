import type { AlertListItem, ServiceMetrics } from "../api/types";
import { judge, type ReadingEntry, type FigureReading, type Limits } from "../assistant/entry";
import { adviceCount, stateSays, verdictOf, worstFirst } from "./assistantReadings";
import { formatAmount, formatRate, formatSeconds, formatShare } from "./metricFormat";

/** What a service's screen holds, which its Assistant entry reads (ADR 0070). */
export interface ServicePage {
  /** The service's name. */
  service: string;
  /** Its metrics read. */
  metrics: ServiceMetrics;
  /** Its open alerts; null while they are read. */
  alerts: AlertListItem[] | null;
}

/** The share of 5xx answers from which the 5xx tile turns red, as ServiceScreen draws it. */
const serverErrorRed = 0.01;

/** Where the guide is, for "More about this page". */
const guide = "https://github.com/civauva/Veyra/blob/main/docs/integrations/README.md";

/**
 * Reads the service's figures against the limits in force. Pure.
 *
 * @param metrics - The service's metrics.
 * @param limits - The limits of the rules that watch it.
 * @returns Each figure's reading.
 */
function readFigures(metrics: ServiceMetrics, limits: Limits): Record<string, FigureReading> {
  const { card } = metrics;
  const read: Record<string, FigureReading> = {};

  if (card.requestsPerSecond !== null) {
    read.requests = {
      value: `${formatRate(card.requestsPerSecond)}/s`,
      tone: "none",
      says:
        card.requestsPerSecond === 0
          ? "No requests in the last 5 minutes."
          : "Requests answered each second over the last 5 minutes, over every instance.",
    };
  }

  const p95 = card.p95Seconds;
  const latencyLimit = limits.of("latency-p95");

  if (p95 !== null) {
    const tone = judge(p95, latencyLimit);

    read.latency = {
      value: formatSeconds(p95),
      tone,
      says: limits.silenced("latency-p95")
        ? "95 of every 100 requests took this long or less. Its rule is ignored here, so nothing alerts on it."
        : !latencyLimit
          ? "95 of every 100 requests took this long or less: the slow end of normal."
          : tone === "ok"
            ? `Quick enough: Veyra warns from ${formatSeconds(latencyLimit.warning)}.`
            : // The rule judges only with enough requests in its window, so a few slow ones raise nothing.
              `Slow: Veyra warns from ${formatSeconds(latencyLimit.warning)} and calls it critical from ${formatSeconds(latencyLimit.critical)}, once enough requests are counted. Routes shows the slowest.`,
    };
  }

  const errors = card.serverErrorRatio;

  if (errors !== null) {
    // No rule watches 5xx answers: the error-rate rule counts error logs. So the figure reads on its tile's own
    // scale, red from 1%, as the screen draws it.
    const tone = errors >= serverErrorRed ? "bad" : "ok";

    read.errors = {
      value: formatShare(errors),
      tone,
      says:
        tone === "ok"
          ? "Few answers fail on the server: the tile turns red from 1%. The error-rate rule watches its error logs."
          : "Too many answers fail on the server: the tile turns red from 1%. Routes sorted by errors shows where; the error-rate rule watches its error logs.",
    };
  }

  if (card.cpuRatio !== null) {
    read.cpu = {
      value: formatShare(card.cpuRatio),
      tone: "none",
      says: "The CPU its processes use, of what they may use. Runtime shows it over the range.",
    };
  }

  if (card.memoryBytes !== null) {
    read.memory = {
      value: formatAmount(card.memoryBytes),
      tone: "none",
      says: "Memory its processes hold, over every instance. Memory that only grows can be a leak.",
    };
  }

  return read;
}

/**
 * The Assistant's entry for a service (ADR 0070): does it answer well. The verdict names the worst open alert first,
 * then the worst figure; latency and errors are read against their rules' limits.
 */
export const serviceAssistant: ReadingEntry<ServicePage> = {
  route: "service",
  name: "Service",
  purpose: "How one service answers: its requests, speed, and failures, and what needs you about it.",
  question: ({ service }) => `Is ${service} answering well?`,
  about: ({ metrics }) => {
    const { card, instanceNames } = metrics;
    const count = instanceNames.length;
    const runtime = card.runtime ? `A ${card.runtime} service` : "A service";
    const where = card.environment ? ` in ${card.environment}` : "";
    const on = count === 0 ? "" : `, on ${count === 1 ? "1 instance" : `${count} instances`}`;

    return `${runtime}${where}${on}.`;
  },
  parts: [
    {
      id: "state",
      icon: "state",
      title: "Its state, and what needs you",
      says:
        "The pill says how the service is; the line under its name says what needs you, if anything. A display name " +
        "an Admin gave it heads the page, with its name in telemetry under it; Admins edit both from Edit (key E).",
    },
    {
      id: "areas",
      icon: "list",
      title: "Its areas",
      says:
        "Each area of the service, lit by its own alerts. Open one to see its details. Simple offers Now, Routes, and " +
        "Checks, and a browser app adds Clicks, where its clicks spend their time; the runtime, dependencies, and logs " +
        "are in Advanced.",
    },
    {
      id: "figures",
      icon: "figures",
      title: "Key figures",
      says:
        "How many requests it answers, how fast, and how many fail. Each opens the routes behind it. A browser app " +
        "shows its Web Vitals in their place in Simple; Advanced shows both.",
    },
    {
      id: "charts",
      icon: "chart",
      title: "Latency and requests over the range",
      says: "How long requests took and how they were answered over the range. A moment opens the routes in it.",
      advanced: true,
    },
  ],
  figures: [
    { id: "requests", part: "figures", label: "Requests" },
    { id: "latency", part: "figures", label: "Latency p95" },
    { id: "errors", part: "figures", label: "5xx answers" },
    { id: "cpu", part: "figures", label: "CPU", advanced: true },
    { id: "memory", part: "figures", label: "Memory", advanced: true },
  ],
  read: ({ service, metrics, alerts }, limits) => {
    const figures = readFigures(metrics, limits);
    const open = worstFirst(alerts);
    const judged = [figures.latency, figures.errors].filter((one): one is FigureReading => one !== undefined);
    const quiet = !metrics.card.requestsPerSecond && open.length === 0;
    const now = [
      figures.requests && `${figures.requests.value} requests`,
      figures.latency && `p95 ${figures.latency.value}`,
      figures.errors && `${figures.errors.value} failing`,
    ].filter(Boolean);
    const worst = judged.find((one) => one.tone === "bad") ?? judged.find((one) => one.tone === "warn");

    return {
      verdict: quiet
        ? {
            headline: "Quiet.",
            text: "No requests in the last 5 minutes, so there is nothing to judge. Logs shows what it did.",
            tone: "none",
          }
        : verdictOf(open, judged, {
            headline: "Answering well.",
            text: `${now.join(", ")}. Nothing needs you.`,
            coping: "Answering",
          }),
      start: open.length > 0 ? "state" : undefined,
      parts: {
        state: stateSays(service, open, adviceCount(alerts)),
        figures:
          now.length === 0
            ? "The figures arrive with the service's next metrics."
            : `Now ${now.join(", ")}. ${worst ? worst.says : "All within their limits."}`,
      },
      figures,
    };
  },
  more: {
    flow: ["Your service's OpenTelemetry SDK", "OTLP to Veyra", "Read over the last 5 minutes"],
    terms: [
      {
        term: "p95",
        meaning: "95 of every 100 requests took this long or less: how the slow end of normal feels to users.",
      },
      {
        term: "5xx",
        meaning:
          "An answer that failed on the server. A 4xx, such as a page not found, is the caller's and not counted.",
      },
    ],
    guide,
  },
};
