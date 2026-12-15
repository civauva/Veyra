import type { AssistantEntry, PageReading } from "../assistant/entry";
import type { ServicesHeader } from "../api/types";

/** Where the guide is, for "More about this page". */
const guide = "https://github.com/civauva/Veyra/blob/main/docs/integrations/README.md";

/**
 * How the Services screen stands now, from its header: critical services first, then warnings, then silent ones.
 *
 * @param header - The figures for every service the filters keep.
 * @returns The line, and the list to start at when a service needs the person.
 */
export function readServices(header: ServicesHeader): PageReading {
  const { critical, warning, silent, total } = header;

  if (critical > 0) {
    return {
      verdict: {
        headline: critical === 1 ? "One service critical." : `${critical} services critical.`,
        text: "They lead the list; a red health opens their open alerts.",
        tone: "bad",
      },
      start: "list",
    };
  }

  if (warning > 0) {
    return {
      verdict: {
        headline: warning === 1 ? "One service with a warning." : `${warning} services with a warning.`,
        text: "Nothing critical; they lead the list and need care soon.",
        tone: "warn",
      },
      start: "list",
    };
  }

  if (silent > 0) {
    return {
      verdict: {
        headline: silent === 1 ? "One service silent." : `${silent} services silent.`,
        text: `Nothing arrived from ${silent === 1 ? "it" : "them"} for 2 hours: stopped, or the telemetry lost on the way.`,
        tone: "warn",
      },
      start: "list",
    };
  }

  return {
    verdict: {
      headline: total === 0 ? "No service yet." : "Every service healthy.",
      text:
        total === 0
          ? "A service shows once it sends telemetry under its service name."
          : `${total === 1 ? "The service has" : `All ${total} services have`} no open alert.`,
      tone: total === 0 ? "none" : "ok",
    },
  };
}

/** The Assistant's entry for the Services screen (ADR 0071): every service that sends telemetry, worst first. */
export const servicesAssistant: AssistantEntry<ServicesHeader> = {
  route: "services",
  name: "Services",
  purpose: "Every service that sends telemetry, worst first, with its requests, latency, and errors.",
  parts: [
    {
      id: "state",
      icon: "state",
      title: "Its state",
      says: "The pill beside the name counts the critical and warning services; it opens the open alerts.",
    },
    {
      id: "figures",
      icon: "figures",
      title: "Figures",
      says: "Simple says how many services need you and how many more are fine. Advanced: services healthy, requests, error rate, p95 latency, and instances over the range; each opens what it counts.",
    },
    {
      id: "filters",
      icon: "filter",
      title: "Find and filter",
      says: "A search by name; Advanced adds the health to list and the order. The server filters, so a link keeps the list.",
    },
    {
      id: "list",
      icon: "table",
      title: "The services",
      says: "Simple lists only the services that need you, critical, warning, or silent, and says how many more are fine; Show them all switches to Advanced, which lists every one. Worst first. A row opens the service; its error rate opens its failed traces, and a red health its open alerts. A name an Admin gave it shows first, with its name in telemetry under it.",
    },
  ],
  read: readServices,
  more: {
    flow: ["Your service, with the OpenTelemetry SDK", "OTLP to Veyra", "Traces and metrics, read per service"],
    terms: [
      { term: "p95", meaning: "95 of every 100 requests were answered faster than this." },
      { term: "Error rate", meaning: "The share of requests answered with a server error (5xx)." },
      { term: "Silent", meaning: "Nothing arrived from the service for 2 hours." },
    ],
    guide,
  },
};
