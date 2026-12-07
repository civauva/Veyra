import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { Setting } from "../api/types";
import { SettingCard } from "./SettingCard";
import { setting } from "./testSettings";

/** A threshold of a rule's card, as the Settings API lists it. */
function threshold(key: string, label: string, value: string, unit: string, kind: Setting["kind"] = "Number"): Setting {
  return setting({ key, section: "Rules", group: "Rule", label, kind, unit, value, default: value });
}

/** Renders a card of the given settings without edits. */
function renderCard(settings: Setting[]) {
  return render(
    <SettingCard
      group="Rule"
      settings={settings}
      edits={new Map()}
      problems={new Map()}
      tagAdvanced={false}
      onEdit={() => {}}
    />,
  );
}

/** The scale's bands and handles, by class, in order. */
function scaleOf(container: HTMLElement) {
  return {
    bands: [...container.querySelectorAll(".threshold-track > i")].map((band) => band.className),
    handles: [...container.querySelectorAll(".threshold-handle")].map((handle) => handle.className),
  };
}

describe("SettingCard", () => {
  it("SettingCard_TwoLevels_DrawsWellWarningAndCritical", () => {
    const { container } = renderCard([
      threshold("Veyra:Alerting:ErrorRate:WarningRatio", "Warning from", "0.01", "%", "Ratio"),
      threshold("Veyra:Alerting:ErrorRate:CriticalRatio", "Critical from", "0.05", "%", "Ratio"),
    ]);

    expect(scaleOf(container)).toEqual({
      bands: ["ok", "warning", "critical"],
      handles: ["threshold-handle warning", "threshold-handle critical"],
    });
  });

  it("SettingCard_ThreeLevelsOfDaysLeft_DrawsTheWorstFromZeroAndAdviceInBlue", () => {
    const { container } = renderCard([
      threshold("Veyra:Alerting:DiskFilling:AdviceDays", "Advice within", "14", "days"),
      threshold("Veyra:Alerting:DiskFilling:WarningDays", "Warning within", "3", "days"),
      threshold("Veyra:Alerting:DiskFilling:CriticalDays", "Critical within", "1", "days"),
    ]);

    const { bands, handles } = scaleOf(container);
    expect(bands).toEqual(["critical", "warning", "advice", "ok"]);
    expect(handles).toEqual(["threshold-handle advice", "threshold-handle warning", "threshold-handle critical"]);

    // Each band runs from one level's threshold to the next: up to 1 day critical, to 3 warning, to 14 advice.
    const widths = [...container.querySelectorAll<HTMLElement>(".threshold-track > i")].map((band) =>
      Number.parseFloat(band.style.width),
    );
    const left = [...container.querySelectorAll<HTMLElement>(".threshold-handle")].map((handle) =>
      Number.parseFloat(handle.style.left),
    );
    expect(widths[0]).toBeCloseTo(left[2] ?? Number.NaN);
    expect((widths[0] ?? 0) + (widths[1] ?? 0)).toBeCloseTo(left[1] ?? Number.NaN);
    expect((widths[0] ?? 0) + (widths[1] ?? 0) + (widths[2] ?? 0)).toBeCloseTo(left[0] ?? Number.NaN);
  });

  it("SettingCard_OneLevel_DrawsNoScale", () => {
    const { container } = renderCard([
      threshold("Veyra:Alerting:DatabaseDeadlocks:WarningDeadlocks", "Warning from", "1", "deadlocks"),
    ]);

    expect(container.querySelector(".threshold-scale")).toBeNull();
  });
});
