import type { AssistantEntry, PageReading } from "../../../assistant/entry";
import type { LogSummary } from "../../../api/types";
import { formatCount } from "../../../logs/format";

/** Where the guide is, for "More about this page". */
const guide = "https://github.com/civauva/Veyra/blob/main/docs/guides/explore.md";

/** The share of error lines from which the line needs care, as the error-rate rule warns (ADR 0012). */
const warnShare = 0.01;

/** The share of error lines from which the line asks to act now, as the error-rate rule calls it critical. */
const badShare = 0.05;

/**
 * How the Logs tab stands now, from the counts of the lines the query matches: the share of them that are errors,
 * judged on the error-rate rule's levels, so a few errors among many lines read as fine.
 *
 * @param summary - The counts of the range, as the server added them up.
 * @returns The line, and the volume to start at when errors need a look.
 */
export function readLogs(summary: LogSummary): PageReading {
  const { total, errors } = summary;

  if (total === 0) {
    return {
      verdict: { headline: "No lines.", text: "Nothing matches the query in the range.", tone: "none" },
    };
  }

  const share = errors / total;
  const percent = `${(share * 100).toFixed(1)}%`;

  if (errors === 0) {
    return {
      verdict: { headline: "No errors.", text: `None of the ${formatCount(total)} lines is an error.`, tone: "ok" },
    };
  }

  if (share >= badShare) {
    return {
      verdict: {
        headline: `${percent} errors.`,
        text: `${formatCount(errors)} of ${formatCount(total)} lines are errors; the volume shows when they came.`,
        tone: "bad",
      },
      start: "volume",
    };
  }

  if (share >= warnShare) {
    return {
      verdict: {
        headline: `${percent} errors.`,
        text: `${formatCount(errors)} of ${formatCount(total)} lines are errors; worth a look soon.`,
        tone: "warn",
      },
      start: "volume",
    };
  }

  return {
    verdict: {
      headline: "Few errors.",
      text: `${formatCount(errors)} of ${formatCount(total)} lines ${errors === 1 ? "is an error" : "are errors"}, under 1%.`,
      tone: "ok",
    },
  };
}

/**
 * The Assistant's entry for Explore's Logs tab (ADR 0071): one query over every line, the lines it matches over the
 * range, and the newest of them.
 */
export const logsAssistant: AssistantEntry<LogSummary> = {
  route: "logs",
  name: "Logs",
  purpose: "Search every log line with one query over the top bar's range, and open a line where it stands.",
  parts: [
    {
      id: "query",
      icon: "search",
      title: "Query",
      says: "One query for every tab: terms such as service:, level>=, and words. Run sends it to the server, which reads it.",
    },
    {
      id: "tabs",
      icon: "link",
      title: "Logs, Traces, Metrics",
      says: "Each tab counts what the same query finds there and opens it. A greyed tab cannot use a term and says why.",
    },
    {
      id: "volume",
      icon: "chart",
      title: "Volume",
      says: "The matching lines over the range, coloured by level. A bar shows only its slice of the range; a level under it shows only its lines.",
    },
    {
      id: "groups",
      icon: "chart",
      title: "Groups",
      says: "With a count after |, such as | count by Tenant, the groups take the volume's place. A group opens its lines.",
    },
    {
      id: "lines",
      icon: "table",
      title: "Lines",
      says: "The newest lines the query matches, five in Simple. A line opens where it stands: what it says, its request, and the lines around it.",
    },
    {
      id: "event-types",
      icon: "list",
      title: "Event types",
      says: "The message templates the lines were written from, new ones marked, in the lines' card: switch to them above the list. A type opens its lines.",
      advanced: true,
    },
    {
      id: "filters",
      icon: "filter",
      title: "Filters",
      says: "The query's terms as chips under the query, to change or remove. The levels are under the volume.",
      advanced: true,
    },
  ],
  read: readLogs,
  more: {
    flow: ["Applications, over OTLP", "Veyra stores each line", "The server reads the query"],
    terms: [
      { term: "Query", meaning: 'Terms joined by AND or a space, such as service:orders level>=warning "timed out".' },
      { term: "Error", meaning: "A line at Error or Fatal. The error-rate rule warns from 1% of a service's lines." },
      { term: "Event type", meaning: "One message template, whatever values fill it." },
    ],
    guide,
  },
};
