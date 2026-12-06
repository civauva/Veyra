import { describe, expect, it } from "vitest";

import { sliceHref } from "./sliceHref";

/** The query of an address. */
function queryOf(href: string): URLSearchParams {
  return new URLSearchParams(href.slice(href.indexOf("?") + 1));
}

describe("sliceHref", () => {
  const slice = { from: "2026-11-09T07:32:00.000Z", to: "2026-11-09T07:34:00.000Z" };

  it("sliceHref_SameScreen_KeepsItsViewAndNarrowsTheRange", () => {
    // A moment of a chart opens its slice on the same screen: the query and the view stay, the preset goes.
    const href = sliceHref("/explore/logs", slice, new URLSearchParams("range=24h&q=level%3Aerror&around=x"));
    const params = queryOf(href);

    expect(href.startsWith("/explore/logs?")).toBe(true);
    expect(params.get("q")).toBe("level:error");
    expect(params.get("range")).toBeNull();
    expect(params.get("around")).toBeNull();
    expect(params.get("from")).toBe(slice.from);
    expect(params.get("to")).toBe(slice.to);
  });

  it("sliceHref_OtherScreen_CarriesOnlyItsOwnParametersAndTheSlice", () => {
    const href = sliceHref("/explore/traces?show=failed", slice);
    const params = queryOf(href);

    expect(href.startsWith("/explore/traces?")).toBe(true);
    expect(params.get("show")).toBe("failed");
    expect(params.get("from")).toBe(slice.from);
    expect([...params.keys()].sort()).toEqual(["from", "show", "to"]);
  });

  it("sliceHref_EarlierSlice_ReplacesIt", () => {
    const href = sliceHref(
      "/hosts",
      slice,
      new URLSearchParams("from=2026-11-01T00:00:00.000Z&to=2026-11-02T00:00:00.000Z"),
    );

    expect(queryOf(href).getAll("from")).toEqual([slice.from]);
    expect(queryOf(href).getAll("to")).toEqual([slice.to]);
  });
});
