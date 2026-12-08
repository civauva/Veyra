import { describe, expect, it } from "vitest";

import type { AuditCheck } from "../api/types";
import { readAudit } from "./AuditScreen.assistant";

/** A check of 120 records, intact unless changed. */
const intact: AuditCheck = {
  at: "2026-12-08T03:00:00Z",
  records: 120,
  intact: true,
  firstBad: null,
  lastSequence: 120,
  lastHash: "ab12",
};

describe("the audit trail's reading", () => {
  it("says the chain is intact", () => {
    const reading = readAudit(intact);

    expect(reading.verdict).toMatchObject({ headline: "The chain is intact.", tone: "ok" });
    expect(reading.verdict.text).toContain("120 records");
    expect(reading.start).toBeUndefined();
  });

  it("names the first record that does not match and starts at the chain", () => {
    const reading = readAudit({ ...intact, intact: false, firstBad: 57 });

    expect(reading.verdict).toMatchObject({ headline: "The chain is broken.", tone: "bad" });
    expect(reading.verdict.text).toContain("Record 57");
    expect(reading.start).toBe("chain");
  });
});
