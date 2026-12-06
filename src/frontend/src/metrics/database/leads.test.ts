import { describe, expect, it } from "vitest";

import { cellPick } from "../../ui/instruments";
import { areaHref, areaOfTab, liveAtHref, movedTabAddress, serverPath, statementHref, waitsHref } from "./leads";

const current = new URLSearchParams("range=7d&sort=waited.desc&cells=x");

describe("leads", () => {
  it("serverPath_NowOrNoArea_IsTheServersOwnAddress", () => {
    expect(serverPath("microsoft.sql_server", "sql 01")).toBe("/databases/microsoft.sql_server/sql%2001");
    expect(serverPath("microsoft.sql_server", "sql-01", "now")).toBe("/databases/microsoft.sql_server/sql-01");
    expect(serverPath("microsoft.sql_server", "sql-01", "waits")).toBe("/databases/microsoft.sql_server/sql-01/waits");
  });

  it("statementHref_KeepsTheRangeOnly_AndOpensAPlanWhenGiven", () => {
    expect(statementHref("microsoft.sql_server", "sql-01", "0xAB", current)).toBe(
      "/databases/microsoft.sql_server/sql-01/queries/0xAB?range=7d",
    );
    expect(statementHref("microsoft.sql_server", "sql-01", "0xAB", current, "0xCD")).toBe(
      "/databases/microsoft.sql_server/sql-01/queries/0xAB?plan=0xCD&range=7d",
    );
  });

  it("areaHref_QueryAndHash_KeepTheRangeAndEndWithThePart", () => {
    expect(
      areaHref("microsoft.sql_server", "sql-01", "backups", current, { query: { day: "2026-11-30" }, hash: "history" }),
    ).toBe("/databases/microsoft.sql_server/sql-01/backups?day=2026-11-30&range=7d#history");
  });

  it("liveAtHref_Moment_OpensLiveAtIt", () => {
    expect(liveAtHref("microsoft.sql_server", "sql-01", "2026-12-01T13:00:00Z", current)).toBe(
      "/databases/microsoft.sql_server/sql-01/live?at=2026-12-01T13%3A00%3A00Z&range=7d",
    );
  });

  it("waitsHref_Types_OpenWaitsWithThemPickedOverTheWindow", () => {
    const href = waitsHref("microsoft.sql_server", "sql-01", current, {
      from: "2026-12-01T00:00:00Z",
      to: "2026-12-02T00:00:00Z",
      types: ["LCK_M_X"],
    });
    const url = new URL(href, "http://veyra");

    expect(url.pathname).toBe("/databases/microsoft.sql_server/sql-01/waits");
    expect(url.searchParams.get("range")).toBe("7d");
    expect(cellPick.read(url.searchParams.get("cells") ?? "")).toEqual({
      from: "2026-12-01T00:00:00Z",
      to: "2026-12-02T00:00:00Z",
      rows: ["LCK_M_X"],
    });
  });

  it("areaOfTab_DatabasesTab_IsTheStorageArea_OthersTheirOwn", () => {
    expect(areaOfTab("databases")).toBe("storage");
    expect(areaOfTab("waits")).toBe("waits");
    expect(areaOfTab("overview")).toBeUndefined();
  });

  it("movedTabAddress_TabInTheQuery_MovesToTheAreasPath_KeepingTheRestAndThePart", () => {
    const known = (tab: string) => ["overview", "waits", "databases"].includes(tab);
    const moved = (area: string | undefined, query: string, hash = "") =>
      movedTabAddress("microsoft.sql_server", "sql-01", area, new URLSearchParams(query), hash, known);

    expect(moved(undefined, "tab=waits&range=7d")).toBe("/databases/microsoft.sql_server/sql-01/waits?range=7d");
    expect(moved(undefined, "tab=databases", "#database-detail-shop")).toBe(
      "/databases/microsoft.sql_server/sql-01/storage#database-detail-shop",
    );
    expect(moved(undefined, "tab=overview&range=1h")).toBe("/databases/microsoft.sql_server/sql-01?range=1h");
    // An address that names its area by its path, or a tab the screen lacks, stays.
    expect(moved("waits", "tab=databases")).toBeNull();
    expect(moved(undefined, "tab=nothing")).toBeNull();
    expect(moved(undefined, "range=7d")).toBeNull();
  });
});
