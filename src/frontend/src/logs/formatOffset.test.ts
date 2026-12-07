import { describe, expect, it } from "vitest";

import { formatOffset } from "./format";

describe("formatOffset", () => {
  it.each([
    [0, "+0 ms"],
    [28, "+28 ms"],
    [1_400, "+1.4 s"],
    [150_000, "+2.5 min"],
  ])("formatOffset_%s_Says%s", (milliseconds, expected) => {
    expect(formatOffset(milliseconds)).toBe(expected);
  });
});
