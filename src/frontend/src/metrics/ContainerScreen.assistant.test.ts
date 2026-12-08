import { describe, expect, it } from "vitest";

import type { AlertListItem, ContainerCard } from "../api/types";
import { readContainer, type ContainerPage } from "./ContainerScreen.assistant";

/** A container with the figures given. */
function card(figures: Partial<ContainerCard> = {}): ContainerCard {
  return {
    name: "shop-worker",
    host: "web-01",
    environment: "production",
    image: "shop/worker:1.4",
    id: "4f2a9c1b7d3e",
    lastSeen: "2026-12-08T08:00:00Z",
    cpuPercent: 12,
    memoryBytes: 200e6,
    memoryLimitBytes: 1e9,
    memoryRatio: 0.2,
    restarts: 0,
    restartsTotal: 0,
    uptimeSeconds: 86_400,
    cpu: { points: [] } as unknown as ContainerCard["cpu"],
    ...figures,
  };
}

/** The page of the container, with its open alerts. */
function page(container: ContainerCard | null, alerts: AlertListItem[] = []): ContainerPage {
  return { name: "shop-worker", host: "web-01", container, alerts };
}

describe("a container's reading", () => {
  it("names a critical open alert first and starts at what needs you", () => {
    const alert = {
      id: 1,
      rule: "container-memory",
      severity: "Critical",
      block: { kind: "container", name: "shop-worker", part: "web-01" },
      value: 0.97,
    } as unknown as AlertListItem;
    const reading = readContainer(page(card(), [alert]));

    expect(reading.verdict).toMatchObject({ headline: "Needs you now.", tone: "bad" });
    expect(reading.start).toBe("needs");
  });

  it("warns of memory near its limit on the rings' scale", () => {
    const reading = readContainer(page(card({ memoryRatio: 0.8 })));

    expect(reading.verdict).toMatchObject({ headline: "Memory to watch.", tone: "warn" });
    expect(reading.start).toBe("now");
  });

  it("says it runs well, and judges nothing without metrics", () => {
    expect(readContainer(page(card())).verdict).toMatchObject({ headline: "Running well.", tone: "ok" });
    expect(readContainer(page(null)).verdict.tone).toBe("none");
  });
});
