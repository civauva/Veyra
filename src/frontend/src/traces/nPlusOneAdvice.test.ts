import { describe, expect, it } from "vitest";

import type { TraceRepeat } from "../api/types";
import { nPlusOneAdvice, statementShape } from "./nPlusOneAdvice";

function repeat(overrides: Partial<TraceRepeat> = {}): TraceRepeat {
  return {
    parentSpanId: "0000000000000001",
    statement: "SELECT d.Id FROM Logistik.Deployment d WHERE d.WeekId = @p0",
    count: 4312,
    totalMs: 21_600,
    medianMs: 5,
    maxMs: 41,
    firstSpanId: "0000000000000002",
    slowestSpanId: "0000000000000003",
    language: "dotnet",
    dbSystem: "mssql",
    ...overrides,
  };
}

describe("statementShape", () => {
  it("statementShape_KeyedRead_NamesTheTableAndTheColumn", () => {
    expect(statementShape("SELECT d.Id FROM Logistik.Deployment d WHERE d.WeekId = @p0")).toEqual({
      table: "Deployment",
      column: "WeekId",
    });
    expect(statementShape('select * from "public"."orders" where "customer_id" = $1')).toEqual({
      table: "orders",
      column: "customer_id",
    });
    expect(statementShape("SELECT [c].[Name] FROM [dbo].[Customers] AS [c] WHERE [c].[Id] = @__id_0")).toEqual({
      table: "Customers",
      column: "Id",
    });
  });

  it("statementShape_SummaryOrHiddenText_HasNoShape", () => {
    expect(statementShape("SELECT customers")).toBeNull();
    expect(statementShape("hidden for your teams")).toBeNull();
  });
});

describe("nPlusOneAdvice", () => {
  it("nPlusOneAdvice_DotnetOnSqlServer_WritesEfCoreWithTheTableAndBatchesUnder2100", () => {
    const advice = nPlusOneAdvice(repeat());

    expect(advice.why).toMatch(/differs only in its parameters/);
    expect(advice.steps[0]?.code).toContain("db.Deployment");
    expect(advice.steps[0]?.code).toContain("ids.Contains(row.WeekId)");
    expect(advice.steps.map((step) => step.text).join(" ")).toMatch(/Include/);
    expect(advice.steps.map((step) => step.text).join(" ")).toMatch(/2,100/);
  });

  it("nPlusOneAdvice_OtherLanguages_SpeakTheirOwnLibraries", () => {
    expect(JSON.stringify(nPlusOneAdvice(repeat({ language: "java" })))).toMatch(/JOIN FETCH/);
    expect(JSON.stringify(nPlusOneAdvice(repeat({ language: "python" })))).toMatch(/selectinload/);
    expect(JSON.stringify(nPlusOneAdvice(repeat({ language: "nodejs", dbSystem: "postgresql" })))).toMatch(
      /ANY\(\$1\)/,
    );
    expect(JSON.stringify(nPlusOneAdvice(repeat({ language: "ruby" })))).toMatch(/includes/);
    expect(JSON.stringify(nPlusOneAdvice(repeat({ language: "php" })))).toMatch(/with\(/);
    expect(JSON.stringify(nPlusOneAdvice(repeat({ language: "go" })))).toMatch(/ANY|IN/);
  });

  it("nPlusOneAdvice_UnknownLanguageAndShape_GivesTheGeneralFix", () => {
    const advice = nPlusOneAdvice(repeat({ language: null, dbSystem: null, statement: "SELECT customers" }));

    expect(advice.why).not.toMatch(/parameters/);
    expect(advice.steps[0]?.text).toMatch(/one query, before the loop/);
    expect(advice.steps[0]?.code).toMatch(/IN \(/);
  });

  it("nPlusOneAdvice_Saving_IsTheTimeAboveTheSlowestRun", () => {
    expect(nPlusOneAdvice(repeat()).savingMs).toBe(21_559);
    expect(nPlusOneAdvice(repeat({ totalMs: 10, maxMs: 30 })).savingMs).toBe(0);
  });
});
