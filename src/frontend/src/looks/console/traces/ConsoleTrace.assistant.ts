import type { AssistantEntry, PageReading } from "../../../assistant/entry";
import type { Trace } from "../../../api/types";
import { formatCount } from "../../../logs/format";
import { firstException } from "../../../traces/traceFigures";
import { formatDuration } from "../../../traces/traceMath";
import { largestLayer, layerNames, percent } from "../../../traces/timeSplit";

/** Where the guide is, for "More about this page". */
const guide = "https://github.com/civauva/Veyra/blob/main/docs/integrations/traces.md";

/**
 * The trace's name as its page heads it: its first span's name, or the first span to arrive when the root has not.
 *
 * @param trace - The trace.
 * @returns The name.
 */
function nameOf(trace: Trace): string {
  const root = trace.spans.find((span) => span.parentSpanId === null) ?? trace.spans[0];

  return root?.name ?? "this request";
}

/**
 * How one trace stands: failed, with the error where the failure most likely began; an N+1 in it; or fine.
 *
 * @param trace - The trace, as the server sent it.
 * @returns The line, and the card to start at when something needs a look.
 */
export function readTrace(trace: Trace): PageReading {
  const { summary } = trace;

  if (summary.failed > 0) {
    const exception = firstException(trace);
    const where = exception ? `${exception.type} in ${exception.service}` : "A span ended in an error";

    return {
      verdict: {
        headline: "Failed.",
        text: `${where}. The card below says what it means and how to fix it.`,
        tone: "bad",
      },
      start: "story",
    };
  }

  const repeat = summary.repeats[0];

  if (repeat) {
    return {
      verdict: {
        headline: "An N+1 in it.",
        text: `One statement ran ${formatCount(repeat.count)} times under one span; its card says how to fix it.`,
        tone: "warn",
      },
      start: "n-plus-one",
    };
  }

  const most = summary.split && summary.split.startsAt !== "server" ? largestLayer(summary.split) : null;

  if (most) {
    return {
      verdict: {
        headline: "No span failed.",
        text: `Most of its ${formatDuration(summary.durationMs)} went to the ${layerNames[most.layer].toLowerCase()}: ${percent(most.share)}. The card below splits it by layer.`,
        tone: "ok",
      },
      start: "split",
    };
  }

  return {
    verdict: {
      headline: "No span failed.",
      text: `It took ${formatDuration(summary.durationMs)} over ${formatCount(summary.spans)} spans.`,
      tone: "ok",
    },
  };
}

/**
 * The Assistant's entry for one trace (ADR 0071): its head and figures, what failed and how to fix it, its N+1s, and
 * the waterfall of its spans with the span picked beside it.
 */
export const traceAssistant: AssistantEntry<Trace> = {
  route: "trace",
  name: "Trace",
  purpose: "One request or job from its first span to its last: where its time went, and what failed.",
  question: (trace) =>
    trace.summary.failed > 0 ? `Why did ${nameOf(trace)} fail?` : `Where did ${nameOf(trace)} spend its time?`,
  parts: [
    {
      id: "state",
      icon: "state",
      title: "The request",
      says: "Its name, OK or Failed, when it started, how long it took, and the services it passed. The buttons open its logs and its service.",
    },
    {
      id: "figures",
      icon: "figures",
      title: "Figures of the trace",
      says: "Duration, spans, errors, and the share of the time on its critical path.",
    },
    {
      id: "split",
      icon: "chart",
      title: "Where the time went",
      says: "One bar from the click to the screen: the browser, the network, the services, the database, and calls Veyra cannot see into, with the largest named. A part of the bar goes into its layer.",
    },
    {
      id: "split-steps",
      icon: "list",
      title: "Drilling in, step by step",
      says: "The time drilled into one step at a time: the click's layers, then what the row picked is made of (a layer's requests or databases, a request's targets, a target's spans), down to a span's details: its time, where it sat on the click, its statement or code, who called it, and Show on the waterfall. On a wide screen the steps stand side by side with an arrow from each picked row; steps without room fold into rails. On a phone one step shows at a time, the steps passed as chips. ‹, Esc, and Back go back one step.",
    },
    {
      id: "split-action",
      icon: "figures",
      title: "The action at p50 and p95",
      says: "Advanced, for a click: how the action's clicks split on a typical and a slow click over the day, and a button that catches the next 20 like it.",
    },
    {
      id: "story",
      icon: "alert",
      title: "What failed",
      says: "Shown when it failed: the span where the failure began, what its error means, and how to fix it. The span opens on the waterfall.",
    },
    {
      id: "n-plus-one",
      icon: "alert",
      title: "N+1 queries",
      says: "One statement run ten times or more under one span, with how to fix it. Show opens its runs on the waterfall.",
    },
    {
      id: "tabs",
      icon: "link",
      title: "Spans, logs, attributes",
      says: "The waterfall of the spans; in Advanced also the log lines of this trace and what sent it.",
    },
    {
      id: "waterfall",
      icon: "chart",
      title: "Waterfall",
      says: "Each span as a bar in time, nested under its caller, the critical path marked; a trace a browser started is coloured by layer. A bar picks the span.",
    },
    {
      id: "span",
      icon: "text",
      title: "Selected span",
      says: "The span picked: its service, how it ended, its attributes and exception. Its links open its logs, its route, and traces like it. Advanced also lists the services in the trace.",
    },
  ],
  read: readTrace,
  more: {
    flow: ["Services, over OTLP", "Veyra stores each span", "The server puts the trace together"],
    terms: [
      { term: "Span", meaning: "One piece of work in the request, such as answering a call or running a query." },
      {
        term: "Critical path",
        meaning: "The chain of spans each step waited on; making them faster makes the request faster.",
      },
      { term: "N+1", meaning: "One statement run again and again under one span, where one query could do." },
    ],
    guide,
  },
};
