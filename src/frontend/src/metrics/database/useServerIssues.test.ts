import { renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type * as client from "../../api/client";
import { api } from "../../api/client";
import { useServerIssues } from "./useServerIssues";

vi.mock("../../api/client", async (importOriginal) => {
  const original = await importOriginal<typeof client>();

  return { ...original, api: { alerts: vi.fn(), databaseEvents: vi.fn() } };
});

describe("useServerIssues", () => {
  it("useServerIssues_Window_AsksForItsAlertsAndOnlyTheEventsThatNeedSomething", async () => {
    vi.mocked(api.alerts).mockResolvedValue({ items: [], next: null });
    vi.mocked(api.databaseEvents).mockResolvedValue([]);
    const window = { from: "2026-11-25T14:00:00.000Z", to: "2026-11-26T14:00:00.000Z" };

    const { result } = renderHook(() => useServerIssues("microsoft.sql_server", "sql-prod-01", "24h", window));

    await waitFor(() => expect(result.current).not.toBeNull());
    // The heartbeat, network records, and the agent's own logins are rated ok on the server: never issues (VEY-233).
    expect(vi.mocked(api.databaseEvents).mock.calls[0]?.[3]).toBe(true);
    expect(vi.mocked(api.alerts).mock.calls[0]?.[0]).toMatchObject({
      window,
      block: "microsoft.sql_server sql-prod-01",
    });
  });
});
