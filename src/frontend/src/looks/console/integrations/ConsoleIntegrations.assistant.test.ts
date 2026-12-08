import { describe, expect, it } from "vitest";

import { branchIntegration, integrationList, prodIntegration } from "../../../integrations/testIntegrations";
import { readIntegrations } from "./ConsoleIntegrations.assistant";

describe("the Integrations screen's reading", () => {
  it("names a server whose reading fails and starts at the list", () => {
    const reading = readIntegrations(integrationList);

    expect(reading.verdict).toMatchObject({ headline: "One server is not read.", tone: "bad" });
    expect(reading.verdict.text).toContain("sql-report-02: login failed");
    expect(reading.start).toBe("list");
  });

  it("is fine when no server fails, and mentions a newer template", () => {
    const behind = { ...prodIntegration, version: "0.1.0" };
    const reading = readIntegrations({ items: [behind, branchIntegration] });

    expect(reading.verdict).toMatchObject({ headline: "Every server is read.", tone: "ok" });
    expect(reading.verdict.text).toContain("One server has a newer template.");
    expect(reading.start).toBeUndefined();
  });

  it("judges nothing with no server", () => {
    expect(readIntegrations({ items: [] }).verdict.tone).toBe("none");
  });
});
