import { describe, expect, it } from "vitest";

import { prodDetails } from "../../../integrations/testIntegrations";
import { integrationAssistant, readIntegration } from "./ConsoleIntegration.assistant";

describe("an integration's reading", () => {
  it("is fine when the Collector runs and every check works", () => {
    const reading = readIntegration(prodDetails);

    expect(reading.verdict).toMatchObject({ headline: "Read as it should be.", tone: "ok" });
    expect(reading.start).toBeUndefined();
  });

  it("starts at what needs you when the Collector stops", () => {
    const reading = readIntegration({ ...prodDetails, collector: { ...prodDetails.collector, healthy: false } });

    expect(reading.verdict).toMatchObject({ headline: "The Collector is not running.", tone: "bad" });
    expect(reading.start).toBe("needs");
  });

  it("starts at what needs you when a check fails", () => {
    const [first, ...rest] = prodDetails.checks;
    const checks = first ? [{ ...first, ok: false }, ...rest] : rest;
    const reading = readIntegration({ ...prodDetails, checks });

    expect(reading.verdict).toMatchObject({ headline: "One check fails.", tone: "bad" });
    expect(reading.start).toBe("needs");
  });

  it("warns when the login lacks a permission", () => {
    const reading = readIntegration({
      ...prodDetails,
      package: { ...prodDetails.package, loginLacks: ["VIEW SERVER STATE"] },
    });

    expect(reading.verdict).toMatchObject({ headline: "The login lacks a permission.", tone: "warn" });
    expect(reading.start).toBe("needs");
  });

  it("names the parts only Advanced shows (VEY-242)", () => {
    const advanced = integrationAssistant.parts.filter((part) => part.advanced).map((part) => part.id);

    expect(advanced).toEqual(["tabs", "collected", "checks", "setup"]);
    expect(integrationAssistant.parts.map((part) => part.id)).toContain("needs");
  });
});
