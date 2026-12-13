import type { AssistantEntry, PageReading } from "../../../assistant/entry";
import type { TracesSummary } from "../../../api/types";
import { formatCount } from "../../../logs/format";
import { failedShare } from "../../../traces/traceWords";

/** Where the guide is, for "More about this page". */
const guide = "https://github.com/civauva/Veyra/blob/main/docs/guides/explore.md";

/** The share of failed traces from which the line needs care, as the error-rate rule warns on lines (ADR 0012). */
const warnShare = 0.01;

/** The share of failed traces from which the line asks to act now. */
const badShare = 0.05;

/**
 * How the Traces tab stands now, from the figures of the range: the share of traces that failed, so a rare failure
 * among many requests reads as fine and a steady one asks for the list, where failed traces come first.
 *
 * @param summary - The figures of the range, as the server counted them.
 * @returns The line, and the list to start at when failures need a look.
 */
export function readTraces(summary: TracesSummary): PageReading {
  const { traces, failed } = summary;

  if (traces === 0) {
    return {
      verdict: { headline: "No traces.", text: "No request matches in the range.", tone: "none" },
    };
  }

  if (failed === 0) {
    return {
      verdict: {
        headline: "None failed.",
        text: `All ${formatCount(traces)} traces ended without an error.`,
        tone: "ok",
      },
    };
  }

  const share = failed / traces;
  const counted = `${formatCount(failed)} of ${formatCount(traces)} traces failed`;

  if (share >= badShare) {
    return {
      verdict: {
        headline: `${failedShare(failed, traces)} failed.`,
        text: `${counted}; the list shows them first.`,
        tone: "bad",
      },
      start: "list",
    };
  }

  if (share >= warnShare) {
    return {
      verdict: {
        headline: `${failedShare(failed, traces)} failed.`,
        text: `${counted}; worth a look soon.`,
        tone: "warn",
      },
      start: "list",
    };
  }

  return {
    verdict: { headline: "Few failed.", text: `${counted}, under 1%.`, tone: "ok" },
  };
}

/**
 * The Assistant's entry for Explore's Traces tab (ADR 0071): every request of the range under the query, failed and
 * slow ones first.
 */
export const tracesAssistant: AssistantEntry<TracesSummary> = {
  route: "traces",
  name: "Traces",
  purpose: "Every request and job of the range under Explore's query, the failed and slow ones first.",
  parts: [
    {
      id: "figures",
      icon: "figures",
      title: "Figures of the range",
      says: "Traces, failed, and slower than p95; Advanced adds the median and the services. Each sets the list to what it counts.",
    },
    {
      id: "filters",
      icon: "filter",
      title: "Filters",
      says: "In Explore, under the query in its card: what to show, the service, and the order; Advanced adds the duration and attributes. The box opens a pasted trace ID.",
    },
    {
      id: "chart",
      icon: "chart",
      title: "Duration over time",
      says: "Each dot is a trace, red when it failed and amber when slow. A dot opens its trace; a box drawn narrows the list.",
    },
    {
      id: "services",
      icon: "list",
      title: "Slowest services",
      says: "The services by their p95, with their failed share. A service filters the list by it.",
      advanced: true,
    },
    {
      id: "list",
      icon: "table",
      title: "Traces",
      says: "One row per trace, worst first, five in Simple. The operation opens the trace's waterfall, the service its page.",
    },
  ],
  read: readTraces,
  more: {
    flow: ["Services, over OTLP", "Veyra stores each span", "The server counts and orders the traces"],
    terms: [
      { term: "Trace", meaning: "One request or job, from its first span to its last." },
      { term: "p95", meaning: "95 of every 100 traces took this long or less; slower ones are marked slow." },
      { term: "Worst first", meaning: "Failed traces first, then the slowest." },
    ],
    guide,
  },
};
