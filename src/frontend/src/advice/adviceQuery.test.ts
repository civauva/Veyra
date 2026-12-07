import { describe, expect, it } from "vitest";

import { adviceAddress, readAdviceFilters, thingAdviceAddress } from "./adviceQuery";

describe("readAdviceFilters", () => {
  it("readAdviceFilters_EmptyAddress_ListsEverythingByImpact", () => {
    expect(readAdviceFilters(new URLSearchParams())).toEqual({
      sources: [],
      kind: null,
      environment: null,
      thing: null,
      sort: "impact",
    });
  });

  it("readAdviceFilters_EveryFilter_ReadsEachWithTheSourcesInTheirOwnOrder", () => {
    const params = new URLSearchParams(
      "source=Tuning&source=SqlServer&kind=database&environment=production&thing=database%3A%3Amicrosoft.sql_server+sql-01&sort=newest",
    );

    expect(readAdviceFilters(params)).toEqual({
      sources: ["SqlServer", "Tuning"],
      kind: "database",
      environment: "production",
      thing: "database::microsoft.sql_server sql-01",
      sort: "newest",
    });
  });

  it("readAdviceFilters_UnknownValues_AreLeftOut", () => {
    const params = new URLSearchParams("source=Weather&source=Alert&source=Alert&kind=planet&sort=loudest");

    expect(readAdviceFilters(params)).toEqual({
      sources: ["Alert"],
      kind: null,
      environment: null,
      thing: null,
      sort: "impact",
    });
  });
});

describe("adviceAddress", () => {
  it("adviceAddress_Filters_KeepsTheRangeAndLeavesOutTheDefaults", () => {
    const current = new URLSearchParams("range=7d&source=Alert&cursor=c-1");

    expect(adviceAddress({ sources: [], kind: "host", environment: null, thing: null, sort: "impact" }, current)).toBe(
      "/advice?range=7d&kind=host",
    );
  });

  it("adviceAddress_EveryFilter_WritesEachSourceOnce", () => {
    expect(
      adviceAddress(
        {
          sources: ["NPlusOne", "Tuning"],
          kind: null,
          environment: "staging",
          thing: "service:staging:orders-api",
          sort: "newest",
        },
        new URLSearchParams(),
      ),
    ).toBe(
      "/advice?source=NPlusOne&source=Tuning&environment=staging&thing=service%3Astaging%3Aorders-api&sort=newest",
    );
  });
});

describe("thingAdviceAddress", () => {
  it("thingAdviceAddress_Thing_OpensTheScreenFilteredToItWithTheRange", () => {
    expect(
      thingAdviceAddress("host::web-01", new URLSearchParams("from=2026-12-01T00:00:00Z&to=2026-12-02T00:00:00Z")),
    ).toBe("/advice?from=2026-12-01T00%3A00%3A00Z&to=2026-12-02T00%3A00%3A00Z&thing=host%3A%3Aweb-01");
  });
});
