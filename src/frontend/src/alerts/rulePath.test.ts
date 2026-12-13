import { describe, expect, it } from "vitest";

import { alertFixPath, newLogRulePath, rulePath, ruleSettingsPath } from "./rulePath";

describe("rulePath", () => {
  it("rulePath_NoSubject_IsTheRuleAlone", () => {
    expect(rulePath("error-rate")).toBe("/alerts/rules/error-rate");
  });

  it("rulePath_Subject_NamesItAndItsPart", () => {
    expect(
      rulePath("db-log-backup-age", { kind: "database", name: "microsoft.sql_server sql-prod-01", part: "shop" }),
    ).toBe("/alerts/rules/db-log-backup-age?kind=database&name=microsoft.sql_server+sql-prod-01&part=shop");
  });

  it("alertFixPath_Alert_OpensAtTheFix", () => {
    expect(alertFixPath("a1")).toBe("/alerts/a1#fix");
  });
});

describe("newLogRulePath", () => {
  it("newLogRulePath_QueryAndEnvironment_StartsTheEditorWithBoth", () => {
    expect(newLogRulePath(" level:error service:billing ", "production")).toBe(
      "/alerts/log-rules/new?q=level%3Aerror+service%3Abilling&environment=production",
    );
  });

  it("newLogRulePath_EveryEnvironment_LeavesTheEnvironmentOut", () => {
    expect(newLogRulePath("level:error", null)).toBe("/alerts/log-rules/new?q=level%3Aerror");
  });
});

describe("rulePath for a rule on a log query", () => {
  it("rulePath_LogRule_IsTheRulesOwnPage", () => {
    expect(rulePath("log:0b6a2c1e-8f1d-4c3a-9a77-2d5d7f8e9a10")).toBe(
      "/alerts/log-rules/0b6a2c1e-8f1d-4c3a-9a77-2d5d7f8e9a10",
    );
  });
});

describe("ruleSettingsPath", () => {
  it("ruleSettingsPath_BuiltInRule_OpensSettingsAtJustThatRule", () => {
    expect(ruleSettingsPath("db-log-backup-age")).toBe("/settings?section=Rules&rule=db-log-backup-age");
  });

  it("ruleSettingsPath_LogRule_OpensTheRulesOwnPage", () => {
    expect(ruleSettingsPath("log:7f2")).toBe("/alerts/log-rules/7f2");
  });
});
