import { describe, expect, it } from "vitest";

import { alertChanges } from "./alertMarks";
import { openWarning } from "./testAlerts";

describe("alertChanges", () => {
  it("alertChanges_ChangesCloseTogether_ShareOneMarkLeadingToTheFirst", () => {
    // Opened at 06:58 and rose to warning at 07:01: three minutes apart on a chart of an hour and a quarter.
    const window = { from: "2026-11-10T06:29:00Z", to: "2026-11-10T07:34:00Z" };

    const changes = alertChanges(openWarning, window, (at) => ({ href: `/at/${at}`, says: "Click" }), "peak 24.1%");

    expect(changes.map((change) => change.label)).toEqual(["opened · warning", "peak 24.1%"]);
    expect(changes[0]?.lead).toEqual({ href: `/at/${openWarning.openedAt}`, says: "Click" });
  });

  it("alertChanges_ChangesFarApart_KeepTheirOwnMarks", () => {
    // Over a narrow window, three minutes is far enough apart to read each label.
    const window = { from: "2026-11-10T06:55:00Z", to: "2026-11-10T07:05:00Z" };

    const changes = alertChanges(openWarning, window, () => null);

    expect(changes.map((change) => change.label)).toEqual(["opened", "warning"]);
  });
});
