import type { AssistantEntry } from "../../../assistant/entry";

/** Where the guide is, for "More about this page". */
const guide = "https://github.com/civauva/Veyra/blob/main/docs/guides/explore.md";

/**
 * The Assistant's entry for Explore's Metrics tab (ADR 0071): everything that sends metrics and how each is doing now,
 * and in Advanced the Explorer of every metric name. It judges nothing itself: each host, service, server, and
 * container is judged on its own page.
 */
export const metricsAssistant: AssistantEntry<null> = {
  route: "metrics",
  name: "Metrics",
  purpose: "Every host, service, database server, and container that sends metrics, and how each is doing now.",
  parts: [
    {
      id: "views",
      icon: "link",
      title: "Overview and Explorer",
      says: "Switch between the overview and the Explorer of every metric name.",
      advanced: true,
    },
    {
      id: "figures",
      icon: "figures",
      title: "Figures",
      says: "How many hosts, services, database servers, and containers send metrics, with disks filling and containers restarting. Each opens its table.",
    },
    {
      id: "find",
      icon: "search",
      title: "Find",
      says: "Keeps the tables to the hosts and services whose names hold the words. A service: or host: in the query keeps them to it.",
    },
    {
      id: "tables",
      icon: "table",
      title: "Hosts, services, databases, containers",
      says: "A table per kind, with how each is doing now. Simple lists only the hosts and services that need you, critical, warning, or silent, and says how many more are fine; Show them all switches to Advanced, which lists every one. A row opens its page and its charts.",
    },
    {
      id: "names",
      icon: "list",
      title: "Metric names",
      says: "Every metric name of the range, found and ranked by the server. A name charts it.",
      advanced: true,
    },
    {
      id: "chart",
      icon: "chart",
      title: "Chart",
      says: "The metric picked: what to show, its split by an attribute, the chart, and each line's latest, average, and highest value.",
      advanced: true,
    },
  ],
  more: {
    flow: [
      "OpenTelemetry SDKs and Collectors",
      "Veyra stores each series",
      "Rates and percentiles worked out when read",
    ],
    terms: [
      { term: "Series", meaning: "One metric name with one set of attributes." },
      { term: "Split", meaning: "One line per value of an attribute, such as one per host." },
    ],
    guide,
  },
};
