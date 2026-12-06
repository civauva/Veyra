import { describe, expect, it } from "vitest";

import { successFrame } from "./jobParts";

describe("the parts of Console's job screens", () => {
  it("successFrame_Share_FramesOnlyWhatNeedsALook", () => {
    expect(successFrame(0.8)).toBe("bad");
    expect(successFrame(0.97)).toBe("warn");
    expect(successFrame(1)).toBeUndefined();
    expect(successFrame(null)).toBeUndefined();
  });
});
