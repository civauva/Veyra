import { describe, expect, it } from "vitest";
import { alertLevels, levelMeaning, levelRank, levelThresholds, levelTone, levelWeather } from "./alertLevels";

describe("alertLevels", () => {
  it("alertLevels_Every_IsTheWorstFirst", () => {
    expect(alertLevels).toEqual(["Critical", "Warning", "Advice"]);
    expect(alertLevels.map(levelRank)).toEqual([3, 2, 1]);
  });

  it("levelTone_EachLevel_IsRedAmberOrBlue", () => {
    expect(alertLevels.map(levelTone)).toEqual(["bad", "warn", "advice"]);
    expect(alertLevels.map(levelWeather)).toEqual(["storm", "shower", "cloud"]);
  });

  it("levelMeaning_EachLevel_SaysWhatItAsksOfAnyone", () => {
    expect(levelMeaning("Critical")).toMatch(/Act now; channels are told at once/);
    expect(levelMeaning("Warning")).toMatch(/nobody is harmed if it waits a day/);
    expect(levelMeaning("Advice")).toMatch(/never sent and never counts against health/);
  });

  it("levelThresholds_TwoLevels_LeavesOutTheLevelTheRuleLacks", () => {
    expect(levelThresholds({ adviceThreshold: null, warningThreshold: 0.01, criticalThreshold: 0.05 })).toEqual([
      { severity: "Warning", threshold: 0.01 },
      { severity: "Critical", threshold: 0.05 },
    ]);
  });

  it("levelThresholds_ThreeLevels_ListsThemTheLowestFirst", () => {
    expect(levelThresholds({ adviceThreshold: 14, warningThreshold: 3, criticalThreshold: 1 })).toEqual([
      { severity: "Advice", threshold: 14 },
      { severity: "Warning", threshold: 3 },
      { severity: "Critical", threshold: 1 },
    ]);
  });

  it("levelThresholds_AdviceOnly_HasOneLevel", () => {
    expect(levelThresholds({ adviceThreshold: 10, warningThreshold: null, criticalThreshold: null })).toEqual([
      { severity: "Advice", threshold: 10 },
    ]);
  });
});
