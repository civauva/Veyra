import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type * as client from "../api/client";
import { api } from "../api/client";
import { checkoutSummary } from "./testIncidents";
import { useIncidentSummaries } from "./useIncidents";

vi.mock("../api/client", async (importOriginal) => {
  const original = await importOriginal<typeof client>();

  return { ...original, api: { incidentSummary: vi.fn() } };
});

describe("useIncidentSummaries", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.mocked(api.incidentSummary).mockReset();
  });

  it("useIncidentSummaries_RefreshComes_ReadsTheSummariesAgain", async () => {
    const later = { ...checkoutSummary, title: "payments-gateway is down" };
    vi.mocked(api.incidentSummary).mockResolvedValueOnce(checkoutSummary).mockResolvedValue(later);
    const { result } = renderHook(() => useIncidentSummaries([checkoutSummary.id]));

    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(result.current.get(checkoutSummary.id)?.title).toBe(checkoutSummary.title);

    // Outside a shell, the summaries are read again every 30 seconds, as the incident itself is.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(30_000);
    });
    expect(result.current.get(checkoutSummary.id)?.title).toBe("payments-gateway is down");
  });
});
