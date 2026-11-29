import { describe, expect, it } from "vitest";

import { headlineParts } from "./headlineParts";

describe("headlineParts", () => {
  it("headlineParts_ServerTitle_SplitsTheServerFromWhatHappened", () => {
    expect(
      headlineParts("SQL Server PC-DRAZAN-2023: the machine has memory again", {
        kind: "database",
        name: "microsoft.sql_server PC-DRAZAN-2023",
        part: null,
      }),
    ).toEqual({ kind: "SQL Server", name: "PC-DRAZAN-2023", event: "The machine has memory again" });
  });

  it("headlineParts_TitleStartingWithTheName_KeepsWhatFollows", () => {
    expect(
      headlineParts("payments-gateway logs 21.6% errors", { kind: "service", name: "payments-gateway", part: null }),
    ).toEqual({ kind: "Service", name: "payments-gateway", event: "Logs 21.6% errors" });
  });

  it("headlineParts_DatabaseOfAServer_NamesBoth", () => {
    expect(
      headlineParts("SQL Server sql-prod-01: shop has had no full backup for 2 days", {
        kind: "database",
        name: "microsoft.sql_server sql-prod-01",
        part: "shop",
      }),
    ).toEqual({ kind: "SQL Server", name: "sql-prod-01 · shop", event: "Shop has had no full backup for 2 days" });
  });

  it("headlineParts_TitleWithoutTheName_KeepsItWhole", () => {
    expect(headlineParts("Disk / on web-01 is full in 9 days", { kind: "host", name: "web-01", part: "/" })).toEqual({
      kind: "Host",
      name: "web-01",
      event: "Disk / on web-01 is full in 9 days",
    });
  });

  it("headlineParts_Container_NamesItsHost", () => {
    expect(
      headlineParts("shop-worker restarted 3 times", { kind: "container", name: "shop-worker", part: "web-01" }),
    ).toEqual({ kind: "Container", name: "shop-worker on web-01", event: "Restarted 3 times" });
  });
});
