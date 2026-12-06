import { act, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { MemoryRouter, useNavigate } from "react-router";
import { describe, expect, it } from "vitest";

import { liveRefresh, useShellTime } from "./useShellTime";

/** The shell's time with a way to follow a link, as a chart's bar or moment does (ADR 0058). */
function useTimeAndLinks() {
  return { time: useShellTime(), navigate: useNavigate() };
}

function wrapper({ children }: { children: ReactNode }) {
  return <MemoryRouter initialEntries={["/explore/logs?q=service%3Apayments&range=15m"]}>{children}</MemoryRouter>;
}

describe("useShellTime", () => {
  it("useShellTime_LinkToAWindowOfItsOwn_StopsLive", async () => {
    const { result } = renderHook(useTimeAndLinks, { wrapper });

    act(() => result.current.time.setLive(true));
    expect(result.current.time.refreshMs).toBe(liveRefresh);

    // A bar's slice ends in the past, so Live stops, as narrowing the range from the top bar does.
    await act(() =>
      result.current.navigate(
        "/explore/logs?q=service%3Apayments&from=2026-12-03T08:00:00.000Z&to=2026-12-03T09:00:00.000Z",
      ),
    );

    expect(result.current.time.live).toBe(false);
    expect(result.current.time.choice.from).toBe("2026-12-03T08:00:00.000Z");
  });

  it("useShellTime_LiveSwitchedOnOverAWindow_StaysOn", () => {
    const { result } = renderHook(useTimeAndLinks, {
      wrapper: ({ children }) => (
        <MemoryRouter initialEntries={["/?from=2026-12-03T08:00:00.000Z&to=2026-12-03T09:00:00.000Z"]}>
          {children}
        </MemoryRouter>
      ),
    });

    act(() => result.current.time.setLive(true));

    expect(result.current.time.live).toBe(true);
  });
});
