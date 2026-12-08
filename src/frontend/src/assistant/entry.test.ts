import { describe, expect, it } from "vitest";

import type { AlertLimit } from "../api/types";
import { figureTags, judge, Limits, partColour, shown, type AssistantEntry } from "./entry";

const limit = (patch: Partial<AlertLimit>): AlertLimit => ({
  rule: "db-cpu",
  advice: null,
  warning: 0.8,
  critical: 0.95,
  windowMinutes: 15,
  lowerIsWorse: false,
  enabled: true,
  ignored: false,
  ...patch,
});

describe("judge", () => {
  it.each([
    [0.79, "ok"],
    [0.8, "warn"],
    [0.94, "warn"],
    [0.95, "bad"],
  ] as const)("reads %d against 80%% and 95%% as %s", (value, tone) => {
    expect(judge(value, limit({}))).toBe(tone);
  });

  it("reads lower as worse for a rule that says so", () => {
    const days = limit({ warning: 14, critical: 3, lowerIsWorse: true });

    expect([judge(30, days), judge(14, days), judge(3, days)]).toEqual(["ok", "warn", "bad"]);
  });

  it("judges nothing without a value or a limit", () => {
    expect([judge(null, limit({})), judge(0.9, undefined)]).toEqual(["none", "none"]);
  });
});

describe("Limits", () => {
  it("leaves out a rule ignored on the thing or switched off, and says so", () => {
    const limits = new Limits([limit({}), limit({ rule: "db-backup-age", ignored: true })]);

    expect(limits.of("db-cpu")?.warning).toBe(0.8);
    expect(limits.of("db-backup-age")).toBeUndefined();
    expect([limits.silenced("db-backup-age"), limits.silenced("db-cpu"), limits.silenced("other")]).toEqual([
      true,
      false,
      false,
    ]);
  });
});

describe("tags and numbers", () => {
  const entry: AssistantEntry<unknown> = {
    route: "database",
    name: "SQL Server",
    purpose: "",
    parts: [
      { id: "state", title: "State", says: "", icon: "state" },
      { id: "inventory", title: "Inventory", says: "", icon: "list", advanced: true },
      { id: "figures", title: "Figures", says: "", icon: "state" },
    ],
    figures: [
      { id: "cpu", part: "figures", label: "CPU" },
      { id: "memory", part: "figures", label: "Memory", advanced: true },
      { id: "blocked", part: "figures", label: "Blocked" },
    ],
    more: { flow: [], terms: [], guide: "" },
  };

  it("give a figure its part's number and a letter, so it never shares a part's name", () => {
    expect(figureTags(entry.parts, entry.figures ?? [])).toEqual({ cpu: "3a", memory: "3b", blocked: "3c" });
  });

  it("number only what Simple shows, so the numbers run 1, 2 on screen", () => {
    const simple = shown(entry, false);

    expect(simple.parts.map((part) => part.id)).toEqual(["state", "figures"]);
    expect(simple.tags).toEqual({ cpu: "2a", blocked: "2b" });
  });
});

describe("partColour", () => {
  it("gives each part its own colour, none of them a state's, and repeats past the end", () => {
    const colours = Array.from({ length: 8 }, (_, index) => partColour(index));

    expect(new Set(colours).size).toBe(8);
    expect(partColour(8)).toBe(partColour(0));
  });
});
