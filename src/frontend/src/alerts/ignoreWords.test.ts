import { describe, expect, it } from "vitest";

import type { AlertIgnore } from "../api/types";
import {
  ignoreChoices,
  ignoreLasts,
  ignoreOnTarget,
  ignoreScope,
  ruleEverywhere,
  ruleEverywhereDetail,
} from "./ignoreWords";

const ignore: AlertIgnore = {
  id: "i1",
  rule: "disk-space",
  kind: "host",
  name: "web-01",
  part: "/boot",
  until: null,
  at: "2026-11-27T10:00:00Z",
  by: "Ana",
};

describe("ignoreChoices", () => {
  it("ignoreChoices_LineWithAPart_OffersTheLineAndTheWholeTarget", () => {
    expect(ignoreChoices({ rule: "disk-space", kind: "host", name: "web-01", part: "/boot" })).toEqual([
      { part: "/boot", title: "Ignore this line", detail: "Disk space of /boot on web-01" },
      { part: null, title: "Ignore disk space on web-01", detail: "Every disk of this host" },
    ]);
  });

  it("ignoreChoices_LineWithoutAPart_OffersTheTargetOnly", () => {
    expect(ignoreChoices({ rule: "error-rate", kind: "service", name: "payments", part: null })).toEqual([
      { part: null, title: "Ignore error rate on payments", detail: "Only this service" },
    ]);
  });

  it("ignoreChoices_AgentLosingTelemetry_OffersItsHost", () => {
    expect(ignoreChoices({ rule: "agent-loss", kind: "host", name: "web-01", part: null })).toEqual([
      { part: null, title: "Ignore agent losing telemetry on web-01", detail: "Only this host" },
    ]);
  });

  it("ignoreChoices_DatabaseServer_NamesTheServerAlone", () => {
    expect(
      ignoreChoices({
        rule: "db-backup-age",
        kind: "database",
        name: "microsoft.sql_server sql-prod-01",
        part: "shop",
      }),
    ).toEqual([
      { part: "shop", title: "Ignore this line", detail: "Backup age of shop on sql-prod-01" },
      {
        part: null,
        title: "Ignore backup age on sql-prod-01",
        detail: "Every database of this server",
      },
    ]);
  });

  it("ignoreChoices_Container_NamesItsHostAsThePart", () => {
    expect(ignoreChoices({ rule: "container-restarts", kind: "container", name: "shop-api", part: "web-01" })).toEqual([
      { part: "web-01", title: "Ignore this line", detail: "Container restarts of shop-api on web-01" },
      { part: null, title: "Ignore container restarts on shop-api", detail: "On every host" },
    ]);
  });

  it("ignoreChoices_FailedJob_IgnoresTheJobOrEveryJobOfTheService", () => {
    expect(ignoreChoices({ rule: "job-failed", kind: "service", name: "CustomerSync", part: "Nightly sync" })).toEqual([
      { part: "Nightly sync", title: "Ignore this line", detail: "Failed job of Nightly sync on CustomerSync" },
      { part: null, title: "Ignore failed job on CustomerSync", detail: "Every job of this service" },
    ]);
  });

  it("ignoreChoices_RuleNameWithAnAcronym_KeepsItsCapitals", () => {
    expect(
      ignoreChoices({ rule: "db-agent-job", kind: "database", name: "microsoft.sql_server s1", part: null })[0]?.title,
    ).toBe("Ignore SQL Agent job on s1");
  });
});

describe("ruleEverywhere", () => {
  it("ruleEverywhere_Rule_SaysItTurnsTheRuleOff", () => {
    expect(ruleEverywhere("disk-space")).toBe("Turn off disk space everywhere");
    expect(ruleEverywhereDetail("host")).toBe("The rule stops for every host · Admin");
    expect(ruleEverywhereDetail("database")).toBe("The rule stops for every server · Admin");
  });
});

describe("ignoreScope", () => {
  it("ignoreScope_OnePart_NamesThePart", () => {
    expect(ignoreScope(ignore)).toBe("web-01 · /boot");
  });

  it("ignoreScope_EveryPart_SaysEvery", () => {
    expect(ignoreScope({ ...ignore, part: null })).toBe("web-01 · every disk");
  });

  it("ignoreScope_PartlessRule_NamesTheTargetOnly", () => {
    expect(ignoreScope({ ...ignore, rule: "error-rate", kind: "service", name: "payments", part: null })).toBe(
      "payments",
    );
  });
});

describe("ignoreLasts", () => {
  const now = new Date("2026-11-27T12:00:00Z");

  it("ignoreLasts_NoEnd_SaysUntilUndone", () => {
    expect(ignoreLasts(ignore, now)).toBe("until undone");
  });

  it("ignoreLasts_Timed_SaysWhatIsLeft", () => {
    expect(ignoreLasts({ ...ignore, until: "2026-11-27T12:40:00Z" }, now)).toBe("40 min left");
    expect(ignoreLasts({ ...ignore, until: "2026-11-27T18:00:00Z" }, now)).toBe("6 h left");
    expect(ignoreLasts({ ...ignore, until: "2026-11-30T12:00:00Z" }, now)).toBe("3 days left");
  });
});

describe("ignoreOnTarget", () => {
  it("ignoreOnTarget_Ignore_NamesTheRuleAndWhatItCovers", () => {
    expect(ignoreOnTarget(ignore)).toBe("Disk space · /boot");
    expect(ignoreOnTarget({ ...ignore, part: null })).toBe("Disk space · every disk");
    expect(ignoreOnTarget({ ...ignore, rule: "error-rate", kind: "service", name: "payments", part: null })).toBe(
      "Error rate",
    );
  });
});
