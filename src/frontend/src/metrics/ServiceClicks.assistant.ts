import type { AssistantEntry } from "../assistant/entry";

/** What a browser app's Clicks area holds, which its Assistant entry reads (ADR 0070). */
export interface ServiceClicksPage {
  /** The browser app's service. */
  service: string;
}

/** Where the guide is, for "More about this page". */
const guide = "https://github.com/civauva/Veyra/blob/main/docs/adr/0086-where-the-time-went.md";

/**
 * The Assistant's entry for a browser app's Clicks area (ADR 0086): where each action's time goes from the click to
 * the screen, and the catch list that traces the next clicks.
 */
export const serviceClicksAssistant: AssistantEntry<ServiceClicksPage> = {
  route: "service",
  name: "Service clicks",
  purpose:
    "Where a browser app's clicks spend their time, from the click to the screen, and the rules that trace the next ones.",
  question: ({ service }) => `Where does the time of ${service}'s clicks go?`,
  about: ({ service }) => `${service}, a web app that runs in its visitors' browsers.`,
  parts: [
    {
      id: "state",
      icon: "state",
      title: "Its state, and what needs you",
      says: "The pill says how the app is; the line under its name says what needs you, if anything.",
    },
    {
      id: "areas",
      icon: "list",
      title: "Its areas",
      says: "Each area of the app, lit by its own alerts. Clicks is a browser app's own area, next to Routes.",
    },
    {
      id: "actions",
      icon: "chart",
      title: "Where the time went",
      says:
        "Each action, the most clicked first, with its time split into browser, network, backend, database, and " +
        "other calls: the thick bar a typical click (p50), the thin one a slow click (p95). A bar opens the slowest " +
        "click's trace; an action with too few clicks offers to catch the next 20.",
    },
    {
      id: "catch",
      icon: "action",
      title: "Catch list",
      says:
        "The rules that trace the next clicks, for every visitor or only your browser, with what each caught and the " +
        "time it has left. Editors on Traces make one with Catch the next… or Trace me, and stop one early.",
    },
    {
      id: "ended",
      icon: "list",
      title: "Ended in the last day",
      says: "The rules that caught enough, ran out of time, or were stopped in the last day.",
      advanced: true,
    },
  ],
  more: {
    flow: ["The app's trackAction helper in the browser", "Its API's spans in the same trace", "Read when opened"],
    terms: [
      { term: "p50", meaning: "A typical click: the traces around the median time." },
      { term: "p95", meaning: "A slow click: the traces from the 90th to the 99th percentile." },
      {
        term: "Network and path",
        meaning: "The call minus the server's own time: DNS, connecting, TLS, proxies, load balancers, and queues.",
      },
      {
        term: "Trace me",
        meaning: "Traces every click of only your browser for 30 minutes, through a link that carries a one-time code.",
      },
    ],
    guide,
  },
};
