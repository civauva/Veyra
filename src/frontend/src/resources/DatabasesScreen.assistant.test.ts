import { describe, expect, it } from "vitest";

import type { DatabasesHeader } from "../api/types";
import { readDatabases } from "./DatabasesScreen.assistant";

/** A header with the figures given and nothing to find otherwise. */
function header(figures: Partial<DatabasesHeader>): DatabasesHeader {
  return {
    servers: 2,
    silent: 0,
    databases: 8,
    dataBytes: null,
    growthBytes: null,
    lateBackups: 0,
    lateBackupFirst: null,
    blockingChains: 0,
    blockingServer: null,
    ...figures,
  };
}

describe("the Databases screen's reading", () => {
  it("puts a silent server first and starts at the list", () => {
    const reading = readDatabases(header({ silent: 1, lateBackups: 2 }));

    expect(reading.verdict).toMatchObject({ headline: "One server silent.", tone: "warn" });
    expect(reading.start).toBe("list");
  });

  it("names the first late backup and starts at the figures", () => {
    const reading = readDatabases(
      header({ lateBackups: 2, lateBackupFirst: { server: "sql-prod-01", database: "Orders" } }),
    );

    expect(reading.verdict).toMatchObject({ headline: "2 backups late.", tone: "warn" });
    expect(reading.verdict.text).toContain("Orders on sql-prod-01");
    expect(reading.start).toBe("figures");
  });

  it("says when blocking holds sessions, and when all is well", () => {
    expect(readDatabases(header({ blockingChains: 1 })).verdict.headline).toBe("One blocking chain now.");
    expect(readDatabases(header({})).verdict).toMatchObject({ headline: "Every server reporting.", tone: "ok" });
  });
});
