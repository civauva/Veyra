import { describe, expect, it } from "vitest";

import { formatRatio } from "../home/homeFormat";
import { alertChanges, levelStory, thresholdGuides } from "./alertMarks";
import { openCritical } from "./testAlerts";

/** Values a minute apart, as a chart's moments. */
function minutes(values: number[]): { at: string; value: number }[] {
  return values.map((value, index) => ({ at: new Date(Date.UTC(2026, 10, 10, 6, index)).toISOString(), value }));
}

describe("thresholdGuides", () => {
  it("thresholdGuides_Levels_AreLabelledZonesLowestFirst", () => {
    expect(thresholdGuides(openCritical, formatRatio)).toEqual([
      { value: 0.01, label: "warning 1%", tone: "warn" },
      { value: 0.05, label: "critical 5%", tone: "bad" },
    ]);
  });
});

describe("levelStory", () => {
  it("levelStory_AboveCriticalMostOfTheTime_SaysNowAndForHowLong", () => {
    const values = minutes([0.002, 0.3, 0.3, 0.3, 0.29]);

    expect(levelStory(openCritical, values, formatRatio)).toBe(
      "Now 29%, above critical 5%. Above it for 4 min of the 5 min shown.",
    );
  });

  it("levelStory_UnderEveryLevel_SaysItStayedUnder", () => {
    expect(levelStory(openCritical, minutes([0.002, 0.003]), formatRatio)).toBe(
      "Now 0.3%, under warning 1% the whole time shown.",
    );
  });

  it("levelStory_NowUnderButEarlierAboveWarning_SaysBoth", () => {
    expect(levelStory(openCritical, minutes([0.02, 0.02, 0.002]), formatRatio)).toBe(
      "Now 0.2%, under warning 1%. Above warning for 2 min of the 3 min shown.",
    );
  });

  it("levelStory_NoValues_SaysNothing", () => {
    expect(levelStory(openCritical, [], formatRatio)).toBeNull();
  });
});

describe("alertChanges", () => {
  it("alertChanges_ChangesCloseTogether_ShareOneMarkLeadingToTheFirst", () => {
    // Opened at 06:58 and rose to critical at 07:01: three minutes apart on a chart of an hour and a quarter.
    const window = { from: "2026-11-10T06:29:00Z", to: "2026-11-10T07:34:00Z" };

    const changes = alertChanges(openCritical, window, (at) => ({ href: `/at/${at}`, says: "Click" }), "peak 24.1%");

    expect(changes.map((change) => change.label)).toEqual(["opened · critical", "peak 24.1%"]);
    expect(changes[0]?.lead).toEqual({ href: `/at/${openCritical.openedAt}`, says: "Click" });
  });

  it("alertChanges_ChangesFarApart_KeepTheirOwnMarks", () => {
    // Over a narrow window, three minutes is far enough apart to read each label.
    const window = { from: "2026-11-10T06:55:00Z", to: "2026-11-10T07:05:00Z" };

    const changes = alertChanges(openCritical, window, () => null);

    expect(changes.map((change) => change.label)).toEqual(["opened", "critical"]);
  });
});
