import { describe, expect, it } from "vitest";

import { cartIssue, pspIssue } from "../../../issues/testIssues";
import { readIssues } from "./ConsoleIssues.assistant";

/** An open issue that neither came back nor is new in a release. */
const steady = { ...pspIssue, regressedAt: null, regressedVersion: null, newInRelease: false };

describe("the Issues screen's reading", () => {
  it("says an issue came back and starts at the list", () => {
    const reading = readIssues([pspIssue, steady]);

    expect(reading.verdict).toMatchObject({ headline: "One issue came back.", tone: "warn" });
    expect(reading.start).toBe("list");
  });

  it("says an issue is new in a release", () => {
    const reading = readIssues([{ ...cartIssue, regressedAt: null, newInRelease: true }]);

    expect(reading.verdict).toMatchObject({ headline: "One issue is new in a release.", tone: "warn" });
    expect(reading.start).toBe("list");
  });

  it("counts open issues without judging them", () => {
    const reading = readIssues([steady, { ...steady, id: 7 }]);

    expect(reading.verdict).toMatchObject({ headline: "2 issues open.", tone: "none" });
    expect(reading.start).toBeUndefined();
  });

  it("says fine when no issue is open", () => {
    expect(readIssues([]).verdict).toMatchObject({ headline: "No open issue.", tone: "ok" });
  });
});
