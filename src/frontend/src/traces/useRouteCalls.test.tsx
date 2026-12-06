import { renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type * as client from "../api/client";
import { api } from "../api/client";
import { useNPlusOneFindings } from "./useNPlusOneFindings";
import { useRouteCalls } from "./useRouteCalls";

vi.mock("../api/client", async (importOriginal) => {
  const original = await importOriginal<typeof client>();

  return { ...original, api: { traceRoutes: vi.fn(), nPlusOneFindings: vi.fn() } };
});

const now = Date.parse("2026-11-30T12:00:00.000Z");

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now });
  vi.mocked(api.traceRoutes).mockResolvedValue({ requests: 0, maxRequests: 2000, routes: [] });
  vi.mocked(api.nPlusOneFindings).mockResolvedValue({ kept: true, findings: [] });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("useRouteCalls", () => {
  it("useRouteCalls_AnsweredWindow_ReadsThatWindow", async () => {
    const { result } = renderHook(() =>
      useRouteCalls("shop-api", "production", "2026-11-30T08:00:00.000Z~2026-11-30T09:00:00.000Z"),
    );

    await waitFor(() => expect(result.current.data).not.toBeNull());
    expect(api.traceRoutes).toHaveBeenCalledWith(
      "shop-api",
      "production",
      { from: "2026-11-30T08:00:00.000Z", to: "2026-11-30T09:00:00.000Z" },
      expect.anything(),
    );
  });

  it("useRouteCalls_Preset_ReadsTheRangeEndingNow", async () => {
    // A service that sends no request metrics has no answered window, so its traces are read over the range itself.
    const { result } = renderHook(() => useRouteCalls("shop-traces", null, "1h"));

    await waitFor(() => expect(result.current.data).not.toBeNull());
    expect(api.traceRoutes).toHaveBeenCalledWith(
      "shop-traces",
      null,
      { from: "2026-11-30T11:00:00.000Z", to: "2026-11-30T12:00:00.000Z" },
      expect.anything(),
    );
  });

  it("useRouteCalls_NoWindow_ReadsNothing", () => {
    const { result } = renderHook(() => useRouteCalls("shop-api", null, null));

    expect(result.current).toEqual({ data: null, error: null });
    expect(api.traceRoutes).not.toHaveBeenCalled();
  });
});

describe("useNPlusOneFindings", () => {
  it("useNPlusOneFindings_Preset_ReadsTheRangeEndingNow", async () => {
    const { result } = renderHook(() => useNPlusOneFindings("shop-traces", null, "1h"));

    await waitFor(() => expect(result.current.data).not.toBeNull());
    expect(api.nPlusOneFindings).toHaveBeenCalledWith(
      "shop-traces",
      null,
      { from: "2026-11-30T11:00:00.000Z", to: "2026-11-30T12:00:00.000Z" },
      expect.anything(),
    );
  });
});
