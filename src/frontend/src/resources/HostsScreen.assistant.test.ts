import { describe, expect, it } from "vitest";

import type { HostsHeader } from "../api/types";
import { readHosts } from "./HostsScreen.assistant";

/** A header with the figures given and every host online otherwise. */
function header(figures: Partial<HostsHeader>): HostsHeader {
  return {
    known: 3,
    online: 3,
    containers: 0,
    cpuAverage: 0.2,
    cpuBusiest: null,
    memoryAverage: 0.4,
    memoryFullest: null,
    disksFilling: 0,
    disksFillingFirst: null,
    ...figures,
  };
}

describe("the Hosts and Containers screens' reading", () => {
  it("names the disk that fills first and starts at the figures", () => {
    const reading = readHosts(
      header({ disksFilling: 1, disksFillingFirst: { host: "web-01", mount: "/var", hoursLeft: 30 } }),
      "host",
    );

    expect(reading.verdict).toMatchObject({ headline: "One disk filling.", tone: "bad" });
    expect(reading.verdict.text).toContain("web-01 /var");
    expect(reading.start).toBe("figures");
  });

  it("counts the silent ones in the screen's own words", () => {
    const reading = readHosts(header({ known: 4, online: 2 }), "container");

    expect(reading.verdict).toMatchObject({ headline: "2 containers silent.", tone: "warn" });
    expect(reading.start).toBe("list");
  });

  it("says every one reports when all is well", () => {
    expect(readHosts(header({}), "host").verdict).toMatchObject({ headline: "Every host reporting.", tone: "ok" });
  });
});
