import { describe, expect, it } from "vitest";

import type { MemoryDetails } from "../api/types";
import { flagWords, memorySize, passingMoment } from "./memoryWords";
import { openMemoryLow } from "./testAlerts";

const memory = openMemoryLow.memory as MemoryDetails;

describe("passingMoment", () => {
  it("calls a signal of a minute at a time with a fifth free a passing moment (VEY-106)", () => {
    expect(passingMoment(memory)).toBe(true);
  });

  it("calls a signal that lasted ten minutes a shortage", () => {
    expect(passingMoment({ ...memory, longestMinutes: 10 })).toBe(false);
  });

  it("calls a machine with almost nothing free a shortage, however short the signal", () => {
    expect(passingMoment({ ...memory, freeLowestBytes: 1024 ** 3 })).toBe(false);
  });

  it("says nothing without the machine's figures", () => {
    expect(passingMoment({ ...memory, machineBytes: null })).toBeNull();
  });
});

describe("flagWords", () => {
  it("counts the times and says how short they were", () => {
    expect(flagWords(memory)).toEqual({ value: "110 times", note: "never longer than a minute" });
  });

  it("says how long in all and at most when it lasted", () => {
    expect(flagWords({ ...memory, flagTimes: 1, flagMinutes: 7, longestMinutes: 7 })).toEqual({
      value: "Once",
      note: "7 min in all, 7 min at most in a row",
    });
  });

  it("says when it did not come on", () => {
    expect(flagWords({ ...memory, flagTimes: 0, flagMinutes: 0, longestMinutes: 0 }).value).toBe("Not today");
  });
});

describe("memorySize", () => {
  it("keeps one decimal below 100 GB, so a dip shows", () => {
    expect(memorySize(11.5 * 1024 ** 3)).toBe("11.5 GB");
    expect(memorySize(64 * 1024 ** 3)).toBe("64 GB");
  });

  it("rounds above 100 GB and uses megabytes below a gigabyte", () => {
    expect(memorySize(128.4 * 1024 ** 3)).toBe("128 GB");
    expect(memorySize(512 * 1024 ** 2)).toBe("512 MB");
  });
});
