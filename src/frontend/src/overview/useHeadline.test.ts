import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type * as client from "../api/client";
import { api } from "../api/client";
import { quietHeadline } from "./testOverview";
import { lookAfterMs, useHeadline } from "./useHeadline";

vi.mock("../api/client", async (importOriginal) => {
  const original = await importOriginal<typeof client>();

  return { ...original, api: { overviewHeadline: vi.fn(), overviewSeen: vi.fn(), markOverviewSeen: vi.fn() } };
});

let hidden = false;

beforeEach(() => {
  vi.useFakeTimers();
  hidden = false;
  vi.spyOn(document, "visibilityState", "get").mockImplementation(() => (hidden ? "hidden" : "visible"));
  vi.mocked(api.overviewSeen).mockResolvedValue({ seenAt: null });
  vi.mocked(api.overviewHeadline).mockResolvedValue(quietHeadline());
  vi.mocked(api.markOverviewSeen).mockResolvedValue(undefined);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/** Lets the reads answer and the clock move on. */
async function pass(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

describe("useHeadline", () => {
  it("useHeadline_OverviewShownHalfAMinute_MarksTheLookOnce", async () => {
    const { result } = renderHook(() => useHeadline(null, "simple", true));
    await pass(0);
    expect(result.current.headline).not.toBeNull();

    await pass(lookAfterMs - 1000);
    expect(api.markOverviewSeen).not.toHaveBeenCalled();

    await pass(1000);
    expect(api.markOverviewSeen).toHaveBeenCalledTimes(1);
  });

  it("useHeadline_TheCity_NeverMarksTheLook", async () => {
    renderHook(() => useHeadline(null, "simple"));

    await pass(lookAfterMs * 3);

    expect(api.markOverviewSeen).not.toHaveBeenCalled();
  });

  it("useHeadline_HeadlineNeverRead_KeepsTheLastLook", async () => {
    vi.mocked(api.overviewHeadline).mockRejectedValue(new Error("down"));
    const { result } = renderHook(() => useHeadline(null, "simple", true));

    await pass(lookAfterMs * 2);

    expect(result.current.error).toBe("down");
    expect(api.markOverviewSeen).not.toHaveBeenCalled();
  });

  it("useHeadline_HiddenTab_WaitsUntilItIsSeen", async () => {
    renderHook(() => useHeadline(null, "simple", true));
    await pass(0);
    hidden = true;

    await pass(lookAfterMs * 2);
    expect(api.markOverviewSeen).not.toHaveBeenCalled();

    hidden = false;
    await pass(lookAfterMs);
    expect(api.markOverviewSeen).toHaveBeenCalledTimes(1);
  });

  it("useHeadline_LeftBeforeHalfAMinute_KeepsTheLastLook", async () => {
    const { unmount } = renderHook(() => useHeadline(null, "simple", true));
    await pass(1000);

    unmount();
    await pass(lookAfterMs);

    expect(api.markOverviewSeen).not.toHaveBeenCalled();
  });

  it("useHeadline_LastLook_IsWhereTheChangesStart", async () => {
    vi.mocked(api.overviewSeen).mockResolvedValue({ seenAt: "2026-05-11T18:40:00Z" });
    renderHook(() => useHeadline("production", "advanced", true));

    await pass(0);

    expect(vi.mocked(api.overviewHeadline).mock.calls[0]?.[0]).toEqual({
      environment: "production",
      since: "2026-05-11T18:40:00Z",
      view: "advanced",
    });
  });

  it("useHeadline_AnotherEnvironment_ShowsNeitherTheOldHeadlineNorItsError", async () => {
    vi.mocked(api.overviewHeadline).mockRejectedValueOnce(new Error("down"));
    const { result, rerender } = renderHook(({ environment }) => useHeadline(environment, "simple"), {
      initialProps: { environment: "production" as string | null },
    });
    await pass(0);
    expect(result.current.error).toBe("down");

    vi.mocked(api.overviewHeadline).mockReturnValue(new Promise(() => {}));
    rerender({ environment: "staging" });

    expect(result.current.error).toBeNull();
    expect(result.current.headline).toBeNull();
  });
});
