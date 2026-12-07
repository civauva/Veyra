import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { setDisplayZone } from "../time/zone";
import { countSentence, openWords, shortThingName, sinceWords, sourceName } from "./adviceWords";
import { diskAdvice, indexAdvice, memoryFinding, nPlusOneAdvice } from "./testAdvice";

beforeEach(() => setDisplayZone("UTC"));

afterEach(() => setDisplayZone("UTC"));

describe("countSentence", () => {
  it("countSentence_RowsOnThings_CountsBoth", () => {
    expect(countSentence(14, 6)).toBe("14 recommendations on 6 things");
    expect(countSentence(1, 1)).toBe("1 recommendation on 1 thing");
  });

  it("countSentence_None_SaysThereIsNoAdvice", () => {
    expect(countSentence(0, 0)).toBe("No advice");
  });
});

describe("sinceWords", () => {
  const now = new Date("2026-12-07T15:00:00Z");

  it("sinceWords_Today_SaysTheClock", () => {
    expect(sinceWords("2026-12-07T06:10:00Z", now)).toBe("since 06:10");
  });

  it("sinceWords_AnEarlierDay_SaysTheDate", () => {
    expect(sinceWords("2026-12-03T06:10:00Z", now)).toBe("since Dec 3");
  });
});

describe("openWords", () => {
  it("openWords_EachSource_SaysWhereTheRowOpens", () => {
    expect(openWords(indexAdvice)).toBe("Open statement");
    expect(openWords(nPlusOneAdvice)).toBe("Open route");
    expect(openWords(diskAdvice)).toBe("Open alert");
    expect(openWords(memoryFinding)).toBe("Open server settings");
    expect(openWords({ ...memoryFinding, link: "/databases/microsoft.sql_server/sql-01/storage" })).toBe(
      "Open storage",
    );
  });
});

describe("shortThingName and sourceName", () => {
  it("shortThingName_DatabaseServer_LeavesOutTheEngine", () => {
    expect(shortThingName("database", "microsoft.sql_server sql-01")).toBe("sql-01");
    expect(shortThingName("container", "web-01/shop-api")).toBe("web-01/shop-api");
  });

  it("sourceName_EverySource_HasAName", () => {
    expect(sourceName("Alert")).toBe("Advice alert");
    expect(sourceName("NPlusOne")).toBe("N+1");
    expect(sourceName("SqlServer")).toBe("SQL Server finding");
    expect(sourceName("Tuning")).toBe("Tuning advice");
  });
});
