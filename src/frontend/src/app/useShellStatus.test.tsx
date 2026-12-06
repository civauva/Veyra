import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { HomeSnapshot } from "../api/types";
import { useHomeSnapshot } from "../home/useHomeSnapshot";
import { useShellStatus } from "./useShellStatus";

vi.mock("../home/useHomeSnapshot", () => ({ useHomeSnapshot: vi.fn() }));

/** A snapshot that lists the given environments, as far as the shell status reads it. */
function snapshotWith(...names: string[]): HomeSnapshot {
  return { environments: names.map((name) => ({ name })) } as unknown as HomeSnapshot;
}

/** Answers the home snapshot with the given one for every environment asked. */
function answer(snapshot: HomeSnapshot | null, error: string | null = null) {
  vi.mocked(useHomeSnapshot).mockReturnValue({ snapshot, error } as ReturnType<typeof useHomeSnapshot>);
}

describe("useShellStatus (VEY-171)", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    vi.mocked(useHomeSnapshot).mockReset();
  });

  it("useShellStatus_NothingKnownYet_IsNotSettledUntilTheFirstSnapshot", () => {
    answer(null);
    const { result, rerender } = renderHook(() => useShellStatus());

    expect(result.current.settled).toBe(false);

    answer(snapshotWith("production", "staging"));
    rerender();

    expect(result.current.settled).toBe(true);
    expect(result.current.environment).toBe("production");
  });

  it("useShellStatus_DefaultWorkedOutBefore_IsSettledAtOnceOnIt", () => {
    localStorage.setItem("veyra.home.defaultEnvironment", JSON.stringify({ environment: "production" }));
    answer(null);

    const { result } = renderHook(() => useShellStatus());

    expect(result.current.settled).toBe(true);
    expect(result.current.environment).toBe("production");
    expect(useHomeSnapshot).toHaveBeenCalledWith("production", true);
    expect(useHomeSnapshot).not.toHaveBeenCalledWith(null, true);
  });

  it("useShellStatus_NoProduction_SettlesOnAllEnvironmentsAndRemembersIt", () => {
    answer(snapshotWith("staging"));

    const { result } = renderHook(() => useShellStatus());

    expect(result.current.settled).toBe(true);
    expect(result.current.environment).toBeNull();
    expect(JSON.parse(localStorage.getItem("veyra.home.defaultEnvironment") ?? "{}")).toEqual({ environment: null });
  });

  it("useShellStatus_RememberedProductionIsGone_MovesToAllEnvironments", () => {
    localStorage.setItem("veyra.home.defaultEnvironment", JSON.stringify({ environment: "production" }));
    answer(snapshotWith("staging"));

    const { result } = renderHook(() => useShellStatus());

    expect(result.current.environment).toBeNull();
  });

  it("useShellStatus_PersonChose_KeepsTheirChoiceOverTheDefault", () => {
    localStorage.setItem("veyra.home.environment", JSON.stringify({ environment: "staging" }));
    answer(snapshotWith("production", "staging"));

    const { result } = renderHook(() => useShellStatus());

    expect(result.current.settled).toBe(true);
    expect(result.current.environment).toBe("staging");

    act(() => result.current.choose(null));

    expect(result.current.environment).toBeNull();
  });

  it("useShellStatus_SnapshotFails_SettlesSoScreensStillOpen", () => {
    answer(null, "Veyra could not be reached.");

    const { result } = renderHook(() => useShellStatus());

    expect(result.current.settled).toBe(true);
  });

  it("useShellStatus_OverviewNotOpenToThePerson_IsSettledWithoutASnapshot", () => {
    answer(null);

    const { result } = renderHook(() => useShellStatus(false));

    expect(result.current.settled).toBe(true);
  });
});
