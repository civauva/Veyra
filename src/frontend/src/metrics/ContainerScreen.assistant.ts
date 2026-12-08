import type { AlertListItem, ContainerCard } from "../api/types";
import type { AssistantEntry, PageReading } from "../assistant/entry";
import { titleOf, worstFirst } from "./assistantReadings";
import { formatShare, shareTone } from "./metricFormat";

/** What a container's screen holds, which its Assistant entry reads (ADR 0071). */
export interface ContainerPage {
  /** The container's name. */
  name: string;
  /** The host it runs on. */
  host: string;
  /** Its figures from the host's read; null when it sent none in the range. */
  container: ContainerCard | null;
  /** Its open alerts. */
  alerts: AlertListItem[];
}

/** Where the guide is, for "More about this page". */
const guide = "https://github.com/civauva/Veyra/blob/main/docs/integrations/docker.md";

/**
 * How a container stands now: its open alerts first, then its memory and CPU on the rings' scale.
 *
 * @param page - The container, its figures, and its open alerts.
 * @returns The line, and the part to start at when something needs the person.
 */
export function readContainer({ name, host, container, alerts }: ContainerPage): PageReading {
  const open = worstFirst(alerts);
  const worst = open[0];

  if (worst) {
    return {
      verdict: {
        headline: worst.severity === "Critical" ? "Needs you now." : "Needs care soon.",
        text: `${titleOf(worst)}.${open.length > 1 ? ` ${open.length - 1} more open.` : ""}`,
        tone: worst.severity === "Critical" ? "bad" : "warn",
      },
      start: "needs",
    };
  }

  if (!container) {
    return {
      verdict: {
        headline: "No metrics.",
        text: `${name} sent no metrics from ${host} in the range: stopped, removed, or not watched.`,
        tone: "none",
      },
    };
  }

  const memory = container.memoryRatio;
  const cpu = container.cpuPercent === null ? null : container.cpuPercent / 100;
  const memoryTone = shareTone(memory);
  const cpuTone = shareTone(cpu);

  if (memoryTone !== "ok" && memory !== null) {
    return {
      verdict: {
        headline: memoryTone === "bad" ? "Close to its memory limit." : "Memory to watch.",
        text: `${formatShare(memory)} of its limit in use. A container past its limit is stopped and started again.`,
        tone: memoryTone,
      },
      start: "now",
    };
  }

  if (cpuTone !== "ok" && cpu !== null) {
    return {
      verdict: {
        headline: "Busy.",
        text: `${formatShare(cpu)} of one CPU over the last 5 minutes. The CPU chart shows since when.`,
        tone: cpuTone,
      },
      start: "cpu",
    };
  }

  return {
    verdict: {
      headline: "Running well.",
      text: `No open alert; CPU ${cpu === null ? "not reported" : formatShare(cpu)}, memory ${memory === null ? "not reported" : formatShare(memory)} of its limit.`,
      tone: "ok",
    },
  };
}

/** The Assistant's entry for a container (ADR 0071): is it running well, and does it have room. */
export const containerAssistant: AssistantEntry<ContainerPage> = {
  route: "container",
  name: "Container",
  purpose: "How one Docker container is: its CPU and memory now, its CPU over the range, and what needs you.",
  question: ({ name }) => `Is ${name} running well, and does it have room?`,
  about: ({ host, container }) => `A container on ${host}${container?.image ? `, running ${container.image}` : ""}.`,
  parts: [
    {
      id: "state",
      icon: "state",
      title: "Its state, and what needs you",
      says: "The pill says how the container is; the line under its name says what needs you. The actions open its logs and its host.",
    },
    {
      id: "areas",
      icon: "list",
      title: "Its areas",
      says: "Each area of the container, lit by its own alerts. Open one to see it.",
    },
    {
      id: "needs",
      icon: "alert",
      title: "What needs you",
      says: "Its open alerts, the worst first, only when there are some. Each opens its alert; How to fix it opens the rule.",
    },
    {
      id: "now",
      icon: "figures",
      title: "Now",
      says: "CPU of one CPU and memory of its limit, as rings, with its restarts and how long it has been up.",
    },
    {
      id: "cpu",
      icon: "chart",
      title: "CPU",
      says: "CPU over the range. Point at a step to read it; a step opens the container's logs then.",
    },
  ],
  read: readContainer,
  more: {
    flow: ["Docker on the host", "OpenTelemetry Collector, docker_stats", "OTLP to Veyra"],
    terms: [
      { term: "CPU of one CPU", meaning: "A container busy on two CPUs reads 200%." },
      {
        term: "Memory limit",
        meaning: "Without a limit of its own, Docker counts the host's memory as the container's limit.",
      },
    ],
    guide,
  },
};
