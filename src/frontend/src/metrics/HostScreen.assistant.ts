import type { AlertListItem, HostMetrics } from "../api/types";
import { judge, type ReadingEntry, type FigureReading, type Limits, type Tone } from "../assistant/entry";
import { adviceCount, stateSays, verdictOf, worstFirst } from "./assistantReadings";
import { formatAmount, formatShare, shareTone } from "./metricFormat";

/** What a host's screen holds, which its Assistant entry reads (ADR 0070). */
export interface HostPage {
  /** The host's name. */
  host: string;
  /** Its metrics read. */
  metrics: HostMetrics;
  /** Its open alerts; null while they are read. */
  alerts: AlertListItem[] | null;
}

/** Where the guide is, for "More about this page". */
const guide = "https://github.com/civauva/Veyra/blob/main/docs/integrations/README.md";

/** Days in whole numbers, one decimal under ten: "1.5 days", "20 days". */
function days(value: number): string {
  const shown = value < 10 ? Number(value.toFixed(1)) : Math.round(value);

  return `${shown} ${shown === 1 ? "day" : "days"}`;
}

/**
 * CPU or memory on the rings' own scale: no rule watches them (ADR 0012), so the reading says what the ring's colour
 * says, amber from 75% and red from 90%.
 */
function ringReading(share: number, what: string, room: string): FigureReading {
  const tone: Tone = shareTone(share);

  return {
    value: formatShare(share),
    tone,
    says:
      tone === "ok"
        ? room
        : `${what} is ${tone === "bad" ? "near its top" : "busy"}: the ring turns amber from 75% and red from 90%. Programs shows what uses it.`,
  };
}

/** The order of tones, best first, for the disk that speaks. */
const toneRank: Tone[] = ["none", "ok", "warn", "bad"];

/**
 * The fullest disk against the disk-space rule, or the rings' scale when no limit applies; and the disk that fills
 * soonest against the disk-filling rule. The worse of the two speaks, its value and its words about the same mount.
 */
function diskReading(metrics: HostMetrics, limits: Limits): FigureReading | undefined {
  const { fullestDisk: fullest, fillingDisk: filling } = metrics.card;

  if (!fullest) {
    return undefined;
  }

  const spaceLimit = limits.of("disk-space");
  const fillingLimit = limits.of("disk-filling");
  const fullValue = formatShare(fullest.ratio);
  // Without a limit read, or with the rule off or ignored, the ring still colours the disk: read it as the ring does.
  const spaceTone = spaceLimit ? judge(fullest.ratio, spaceLimit) : shareTone(fullest.ratio);
  const space: FigureReading = {
    value: fullValue,
    tone: spaceTone,
    says: limits.silenced("disk-space")
      ? `${fullest.mountpoint} is the fullest disk, ${fullValue} used. Its rule is ignored here, so nothing alerts on it.`
      : !spaceLimit
        ? spaceTone === "ok"
          ? `${fullest.mountpoint}, the fullest disk, has room: the ring turns amber from 75% used.`
          : `${fullest.mountpoint} is ${fullValue} used: the ring turns amber from 75% and red from 90%. Disks shows each one.`
        : spaceTone === "ok"
          ? `${fullest.mountpoint} has room: Veyra warns from ${formatShare(spaceLimit.warning)} used.`
          : `${fullest.mountpoint} is ${fullValue} used: Veyra warns from ${formatShare(spaceLimit.warning)} and calls it critical from ${formatShare(spaceLimit.critical)}. Disks shows each one.`,
  };
  const fillingTone = filling ? judge(filling.daysUntilFull, fillingLimit) : "none";

  if (
    filling &&
    filling.daysUntilFull !== null &&
    (fillingTone === "warn" || fillingTone === "bad") &&
    toneRank.indexOf(fillingTone) > toneRank.indexOf(spaceTone)
  ) {
    return {
      value: formatShare(filling.ratio),
      tone: fillingTone,
      says: `${filling.mountpoint} is full in about ${days(filling.daysUntilFull)} at the last day's pace. Disks shows what fills it.`,
    };
  }

  return space;
}

/**
 * Reads the host's figures: CPU and memory on the rings' scale, and its disks against their rules. Pure.
 *
 * @param metrics - The host's metrics.
 * @param limits - The limits of the rules that watch it.
 * @returns Each figure's reading.
 */
function readFigures(metrics: HostMetrics, limits: Limits): Record<string, FigureReading> {
  const { card } = metrics;
  const read: Record<string, FigureReading> = {};

  if (card.cpuRatio !== null) {
    read.cpu = ringReading(card.cpuRatio, "CPU", "Room to spare over the last 5 minutes.");
  }

  if (card.memoryRatio !== null) {
    read.memory = ringReading(
      card.memoryRatio,
      "Memory",
      "Room to spare. It leaves out the cache, which the system gives back when programs need it.",
    );
  }

  const disk = diskReading(metrics, limits);

  if (disk) {
    read.disk = disk;
  }

  return read;
}

/**
 * The Assistant's entry for a host (ADR 0070): is it healthy, and does it have room. The verdict names the worst open
 * alert first, then the worst figure; its disks are read against their rules' limits.
 */
export const hostAssistant: ReadingEntry<HostPage> = {
  route: "host",
  name: "Host",
  purpose: "How one machine is: its CPU, memory, and disks, and what needs you about it.",
  question: ({ host }) => `Is ${host} healthy, and does it have room?`,
  about: ({ metrics }) => {
    const { card } = metrics;
    const size = [
      card.cpus === null ? null : `${card.cpus} ${card.cpus === 1 ? "CPU" : "CPUs"}`,
      card.memoryBytes === null ? null : `${formatAmount(card.memoryBytes)} of memory`,
    ].filter(Boolean);

    return `${card.os ?? "A host"}${size.length === 0 ? "" : `, with ${size.join(" and ")}`}.`;
  },
  parts: [
    {
      id: "state",
      icon: "state",
      title: "Its state, and what needs you",
      says:
        "The pill says how the host is; the line under its name says what needs you, if anything. A display name " +
        "an Admin gave it heads the page, with its name in telemetry under it; Admins edit both from Edit (key E). " +
        "When the host stops reporting, a band under it says since when, and leads to why.",
    },
    {
      id: "areas",
      icon: "list",
      title: "Its areas",
      says:
        "Each area of the host, lit by its own alerts. Open one to see its details. Simple offers Now, Resources, " +
        "and Checks; its programs, containers, and dependencies are in Advanced.",
    },
    {
      id: "now",
      icon: "figures",
      title: "Now",
      says:
        "CPU, memory, and the fullest disk in use now. Each ring opens its chart over the range. Advanced adds the " +
        "host's recent errors from its logs.",
    },
  ],
  figures: [
    { id: "cpu", part: "now", label: "CPU" },
    { id: "memory", part: "now", label: "Memory" },
    { id: "disk", part: "now", label: "Fullest disk" },
  ],
  read: ({ host, metrics, alerts }, limits) => {
    const figures = readFigures(metrics, limits);
    const open = worstFirst(alerts);
    const judged = [figures.disk, figures.cpu, figures.memory].filter((one): one is FigureReading => one !== undefined);
    const now = [
      figures.cpu && `CPU ${figures.cpu.value}`,
      figures.memory && `memory ${figures.memory.value}`,
      figures.disk && metrics.card.fullestDisk && `${metrics.card.fullestDisk.mountpoint} ${figures.disk.value}`,
    ].filter(Boolean);
    const worst = judged.find((one) => one.tone === "bad") ?? judged.find((one) => one.tone === "warn");

    return {
      verdict: verdictOf(open, judged, {
        headline: "Healthy, with room.",
        text: `${now.join(", ")}. Nothing needs you.`,
        coping: "Coping",
      }),
      start: open.length > 0 ? "state" : undefined,
      parts: {
        state: stateSays(host, open, adviceCount(alerts)),
        now:
          now.length === 0
            ? "The figures arrive with the Collector's next read."
            : `Now ${now.join(", ")}. ${worst ? worst.says : "All with room."}`,
      },
      figures,
    };
  },
  more: {
    flow: ["The host", "OpenTelemetry Collector, hostmetrics", "OTLP to Veyra"],
    terms: [
      {
        term: "Memory in use",
        meaning: "Memory programs hold. The cache is left out: the system gives it back when programs need it.",
      },
      {
        term: "Days until full",
        meaning: "When a disk is full if it keeps filling at the pace of its last day.",
      },
    ],
    guide,
  },
};
