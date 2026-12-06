import { describe, expect, it } from "vitest";

import { queryOrderWords, querySortOf, statementSort } from "./querySort";

describe("querySort", () => {
  it("querySortOf_ColumnTheServerRanksBy_IsItsSortName", () => {
    expect(querySortOf({ key: "reads", direction: "desc" })).toBe("reads");
    expect(querySortOf({ key: "timePerRun", direction: "desc" })).toBe("timePerRun");
    expect(querySortOf({ key: "cpu", direction: "desc" })).toBe("cpu");
    expect(querySortOf({ key: "runs", direction: "desc" })).toBe("runs");
  });

  it("querySortOf_AscendingAsked_RanksHighestFirstAnyway", () => {
    // The server ranks each measure highest first only; the order it answers is the order the heading shows.
    expect(querySortOf({ key: "reads", direction: "asc" })).toBe("reads");
  });

  it("querySortOf_NoneOrAColumnTheServerCannotRankBy_IsTotalTime", () => {
    expect(querySortOf(null)).toBe("totalTime");
    expect(querySortOf({ key: "database", direction: "desc" })).toBe("totalTime");
    expect(querySortOf({ key: "waited", direction: "desc" })).toBe("totalTime");
  });

  it("statementSort_ServerSortName_IsTheHeadingHighestFirst", () => {
    expect(statementSort("runs")).toEqual({ key: "runs", direction: "desc" });
  });

  it("queryOrderWords_EachSort_SaysWhatComesFirst", () => {
    expect(queryOrderWords("totalTime")).toBe("the most time first");
    expect(queryOrderWords("timePerRun")).toBe("the slowest run first");
    expect(queryOrderWords("reads")).toBe("the most reads first");
    expect(queryOrderWords("cpu")).toBe("the most CPU first");
    expect(queryOrderWords("runs")).toBe("the most runs first");
  });
});
