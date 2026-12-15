import type { AssistantEntry, AssistantPartSpec, PageReading } from "../assistant/entry";
import type { HostsHeader } from "../api/types";

/** A kind the screen lists, in the words a reading uses. */
type Kind = "host" | "container";

/**
 * How the Hosts or the Containers screen stands now, from its header: a disk that fills first, then silent ones.
 *
 * @param header - The figures for every host or container the filters keep.
 * @param kind - What the screen lists.
 * @returns The line, and the part to start at when something needs the person.
 */
export function readHosts(header: HostsHeader, kind: Kind): PageReading {
  const { known, online, disksFilling, disksFillingFirst } = header;
  const silent = known - online;
  const many = kind === "host" ? "hosts" : "containers";

  if (disksFilling > 0 && disksFillingFirst) {
    return {
      verdict: {
        headline: disksFilling === 1 ? "One disk filling." : `${disksFilling} disks filling.`,
        text: `${disksFillingFirst.host} ${disksFillingFirst.mount} is full in about ${disksFillingFirst.hoursLeft} h. Its tile opens what it means and how to fix it.`,
        tone: "bad",
      },
      start: "figures",
    };
  }

  if (silent > 0) {
    return {
      verdict: {
        headline: silent === 1 ? `One ${kind} silent.` : `${silent} ${many} silent.`,
        text: `Nothing arrived from ${silent === 1 ? "it" : "them"} in the last 5 minutes. Silent ones stay listed, so a dead one is never missing.`,
        tone: "warn",
      },
      start: "list",
    };
  }

  return {
    verdict: {
      headline: known === 0 ? `No ${kind} yet.` : `Every ${kind} reporting.`,
      text:
        known === 0
          ? `A ${kind} shows once an agent sends its metrics.`
          : `${online} of ${known} online, and no disk fills within 30 days.`,
      tone: known === 0 ? "none" : "ok",
    },
  };
}

/**
 * The parts both lists share, worded for the kind.
 *
 * @param kind - What the screen lists.
 * @returns The parts, in reading order.
 */
function partsOf(kind: Kind): AssistantPartSpec[] {
  const many = kind === "host" ? "hosts" : "containers";

  return [
    {
      id: "state",
      icon: "state",
      title: "Its state",
      says: "The pill beside the name counts the silent ones and the disks filling; it opens the first disk's rule, or the silent ones.",
    },
    {
      id: "figures",
      icon: "figures",
      title: "Figures",
      says: `Simple says how many ${many} need you and how many more are fine. Advanced: online, containers, average CPU and memory, and disks filling; each opens what it names: the silent ${many}, the busiest one, the disk's rule.`,
    },
    {
      id: "filters",
      icon: "filter",
      title: "Find and filter",
      says: "A search by name; Advanced adds health, online or silent, and the order. The server filters, so a link keeps the list.",
    },
    {
      id: "list",
      icon: "table",
      title: kind === "host" ? "The hosts" : "The containers",
      says: `Simple lists only the ${many} that need you, critical, warning, or silent, and says how many more are fine; Show them all switches to Advanced, which lists every one. Worst first: critical, warning, silent, then the rest. A row opens its page; a red health opens its open alerts${kind === "host" ? ", and a service opens its own page" : ""}. A name an Admin gave it shows first, with its name in telemetry under it.`,
    },
  ];
}

/** The Assistant's entry for the Hosts screen (ADR 0071): every machine Veyra knows, online or not. */
export const hostsAssistant: AssistantEntry<HostsHeader> = {
  route: "hosts",
  name: "Hosts",
  purpose: "Every machine Veyra knows, online or not, with its CPU, memory, fullest disk, and what runs on it.",
  parts: partsOf("host"),
  read: (header) => readHosts(header, "host"),
  more: {
    flow: ["The host", "OpenTelemetry Collector, hostmetrics", "OTLP to Veyra"],
    terms: [
      { term: "Silent", meaning: "Nothing arrived from it in the last 5 minutes." },
      { term: "Disk filling", meaning: "A disk whose growth of the last hours fills it within 30 days." },
    ],
    guide: "https://github.com/civauva/Veyra/blob/main/docs/integrations/agents.md",
  },
};

/** The Assistant's entry for the Containers screen (ADR 0071): every container Veyra knows, and its host. */
export const containersAssistant: AssistantEntry<HostsHeader> = {
  route: "containers",
  name: "Containers",
  purpose: "Every container Veyra knows, online or not, with its CPU, memory, and the host it runs on.",
  parts: partsOf("container"),
  read: (header) => readHosts(header, "container"),
  more: {
    flow: ["Docker on the host", "OpenTelemetry Collector, docker_stats", "OTLP to Veyra"],
    terms: [{ term: "Silent", meaning: "Nothing arrived from it in the last 5 minutes." }],
    guide: "https://github.com/civauva/Veyra/blob/main/docs/integrations/docker.md",
  },
};
