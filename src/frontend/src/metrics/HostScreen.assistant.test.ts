import { describe, expect, it } from "vitest";

import type { AlertLimit, AlertListItem, HostMetrics, MetricDisk } from "../api/types";
import { Limits } from "../assistant/entry";
import { hostAssistant, type HostPage } from "./HostScreen.assistant";

function rule(name: string, warning: number, critical: number, patch: Partial<AlertLimit> = {}): AlertLimit {
  return {
    rule: name,
    advice: 30,
    warning,
    critical,
    windowMinutes: 15,
    lowerIsWorse: false,
    enabled: true,
    ignored: false,
    ...patch,
  };
}

/** The limits as an installation has them by default: disk space as a share in use, filling in days. */
const limits = new Limits([
  rule("disk-space", 0.85, 0.95, { advice: null }),
  rule("disk-filling", 7, 2, { lowerIsWorse: true }),
]);

function disk(ratio: number, daysUntilFull: number | null = null, mountpoint = "/"): MetricDisk {
  return { mountpoint, device: null, usedBytes: ratio * 100e9, totalBytes: 100e9, ratio, daysUntilFull };
}

/** A host whose figures are as given. */
function page(
  figures: {
    cpu?: number | null;
    memory?: number | null;
    fullest?: MetricDisk | null;
    filling?: MetricDisk | null;
  } = {},
  alerts: AlertListItem[] = [],
): HostPage {
  const metrics = {
    card: {
      name: "app-01",
      environment: null,
      os: "Ubuntu 24.04",
      cpus: 8,
      memoryBytes: 32 * 1024 ** 3,
      lastSeen: "2026-12-08T08:00:00Z",
      cpuRatio: figures.cpu === undefined ? 0.3 : figures.cpu,
      memoryRatio: figures.memory === undefined ? 0.5 : figures.memory,
      load: 1.2,
      fullestDisk: figures.fullest === undefined ? disk(0.4) : figures.fullest,
      fillingDisk: figures.filling === undefined ? null : figures.filling,
      cpu: { label: "cpu", latest: 0.3, points: [] },
    },
    fillingDisks: figures.filling ? 1 : 0,
    restartingContainers: 0,
    disks: [],
    cpu: [],
    memory: [],
    network: [],
    diskIo: [],
    load: [],
    containers: [],
  } as unknown as HostMetrics;

  return { host: "app-01", metrics, alerts };
}

function alert(severity: "Warning" | "Critical"): AlertListItem {
  return {
    id: "a1",
    rule: "disk-space",
    environment: null,
    block: { kind: "host", name: "app-01", part: "/", id: "host::app-01" },
    severity,
    worst: severity,
    value: 0.96,
    peak: 0.96,
    peakAt: null,
    threshold: 0.95,
    windowSeconds: 900,
    openedAt: "2026-12-08T07:40:00Z",
    updatedAt: "2026-12-08T08:00:00Z",
    resolvedAt: null,
  } as AlertListItem;
}

const read = (data: HostPage, with_ = limits) => hostAssistant.read(data, with_);

describe("the host's Assistant entry", () => {
  it("asks whether the host is healthy and says what it is", () => {
    const data = page();

    expect(hostAssistant.route).toBe("host");
    expect(hostAssistant.question(data)).toBe("Is app-01 healthy, and does it have room?");
    expect(hostAssistant.about(data)).toBe("Ubuntu 24.04, with 8 CPUs and 32 GB of memory.");
  });

  it("says it is healthy when every figure has room and nothing is open", () => {
    const reading = read(page());

    expect(reading.verdict.tone).toBe("ok");
    expect(reading.verdict.headline).toBe("Healthy, with room.");
    expect(reading.figures.disk?.says).toContain("85%");
  });

  it("judges the fullest disk as a share in use, at and past each level", () => {
    expect(read(page({ fullest: disk(0.849) })).figures.disk?.tone).toBe("ok");
    expect(read(page({ fullest: disk(0.85) })).figures.disk?.tone).toBe("warn");
    expect(read(page({ fullest: disk(0.97) })).figures.disk?.tone).toBe("bad");
  });

  it("judges a filling disk by its days until full, fewer being worse", () => {
    const soon = read(page({ fullest: disk(0.5), filling: disk(0.5, 1.5, "/data") }));

    expect(soon.figures.disk?.tone).toBe("bad");
    expect(soon.figures.disk?.says).toContain("/data");
    expect(read(page({ fullest: disk(0.5), filling: disk(0.5, 20, "/data") })).figures.disk?.tone).toBe("ok");
  });

  it("reads CPU and memory on the rings' own scale, since no rule watches them", () => {
    expect(read(page({ cpu: 0.5 })).figures.cpu?.tone).toBe("ok");
    expect(read(page({ cpu: 0.8 })).figures.cpu?.tone).toBe("warn");
    expect(read(page({ memory: 0.95 })).figures.memory?.tone).toBe("bad");
  });

  it("puts an open critical alert before any figure, and names the worst figure otherwise", () => {
    expect(read(page({}, [alert("Critical")])).verdict.headline).toBe("Needs you now.");

    const busy = read(page({ cpu: 0.8 }));

    expect(busy.verdict.tone).toBe("warn");
    expect(busy.verdict.text).toBe(busy.figures.cpu?.says);
  });

  it("speaks of the worse disk, its value and its words about the same mount", () => {
    const reading = read(page({ fullest: disk(0.97, null, "/"), filling: disk(0.6, 5, "/data") }));

    expect(reading.figures.disk?.tone).toBe("bad");
    expect(reading.figures.disk?.says).toContain("/ is");
    expect(reading.figures.disk?.value).toBe("97%");

    const filling = read(page({ fullest: disk(0.6, null, "/"), filling: disk(0.5, 1.5, "/data") }));

    expect(filling.figures.disk?.says).toContain("/data");
    expect(filling.figures.disk?.value).toBe("50%");
  });

  it("falls back to the rings' scale for a disk without a limit, and never calls it healthy unjudged", () => {
    const reading = read(page({ fullest: disk(0.95) }), new Limits());

    expect(reading.figures.disk?.tone).toBe("bad");
    expect(reading.verdict.tone).toBe("bad");
  });

  it("says an ignored rule alerts on nothing, and reads a host without disks", () => {
    const ignored = new Limits([rule("disk-space", 0.85, 0.95, { ignored: true })]);

    expect(read(page({ fullest: disk(0.97) }), ignored).figures.disk?.says).toContain("ignored here");
    expect(read(page({ fullest: null })).figures.disk).toBeUndefined();
  });

  it("says Simple offers the short areas and leaves the host's logs to Advanced", () => {
    const says = (id: string) => hostAssistant.parts.find((part) => part.id === id)?.says;

    expect(says("areas")).toContain("programs, containers, and dependencies are in Advanced");
    expect(says("now")).toContain("Advanced adds the host's recent errors");
  });

  it("keeps Simple to at most four figures", () => {
    expect(hostAssistant.figures.filter((figure) => !figure.advanced).length).toBeLessThanOrEqual(4);
  });
});
