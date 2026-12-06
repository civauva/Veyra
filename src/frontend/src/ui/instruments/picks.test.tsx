import { act, fireEvent, render, renderHook, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { MemoryRouter, useLocation } from "react-router";
import { describe, expect, it, vi } from "vitest";

import { PickChip } from "./PickChip";
import { bandPick, cellCodec, cellPick, timePick, usePick } from "./picks";

/** The address's query, for a test to read. */
function Where() {
  return <p data-testid="search">{useLocation().search}</p>;
}

/** A router at a screen with the shared range of the last three hours. */
function at(search: string) {
  return function Wrapper({ children }: { children: ReactNode }) {
    return (
      <MemoryRouter initialEntries={[`/services/orders-api/routes${search}`]}>
        {children}
        <Where />
      </MemoryRouter>
    );
  };
}

const from = "2026-11-26T13:40:00.000Z";
const to = "2026-11-26T14:30:00.000Z";

describe("picks", () => {
  it("codecs_WriteAndRead_GiveTheSamePick", () => {
    expect(timePick.read(timePick.write({ from, to }))).toEqual({ from, to });
    expect(bandPick.read(bandPick.write({ from, to, low: 1000, high: 5000 }))).toEqual({
      from,
      to,
      low: 1000,
      high: 5000,
    });
    expect(cellPick.read(cellPick.write({ from, to, rows: ["LCK_M_*", "a,b"] }))).toEqual({
      from,
      to,
      rows: ["LCK_M_*", "a,b"],
    });
  });

  it("codecs_EditedValues_AreNoPick", () => {
    expect(timePick.read("yesterday~today")).toBeNull();
    expect(timePick.read(`${to}~${from}`)).toBeNull();
    expect(bandPick.read(`${from}~${to}~5~1`)).toBeNull();
    expect(cellPick.read(`${from}~${to}~`)).toBeNull();
  });

  it("cellPick_RowNotEncodedRightly_IsNoPickAndNoCrash", () => {
    // A hand-edited address can hold a percent sign that starts no character, as %E0 alone.
    expect(cellPick.read(`${from}~${to}~%E0`)).toBeNull();
    expect(cellCodec(true).read(`${from}~${to}~a,%E0`)).toBeNull();

    const { result } = renderHook(() => usePick(cellPick, "cells"), { wrapper: at(`?cells=${from}~${to}~%25E0`) });
    expect(result.current.pick).toBeNull();
  });

  it("cellCodec_WindowAlone_ReadsWithNoRowsOnlyWhenAllowed", () => {
    expect(cellCodec(true).write({ from, to, rows: [] })).toBe(`${from}~${to}`);
    expect(cellCodec(true).read(`${from}~${to}`)).toEqual({ from, to, rows: [] });
    expect(cellPick.read(`${from}~${to}`)).toBeNull();
    expect(cellCodec(true).read(`${from}~${to}~1~2`)).toBeNull();
  });

  it("usePick_SetAndClear_KeepThePickInTheAddressAndLeaveTheRange", () => {
    const { result } = renderHook(() => usePick(bandPick), { wrapper: at("?range=3h") });

    act(() => result.current.setPick({ from, to, low: 1000, high: 5000 }));
    expect(result.current.pick).toEqual({ from, to, low: 1000, high: 5000 });
    expect(screen.getByTestId("search").textContent).toContain("range=3h");

    act(() => result.current.clear());
    expect(result.current.pick).toBeNull();
    expect(screen.getByTestId("search").textContent).toBe("?range=3h");
  });

  it("usePick_AsRange_MakesThePickTheSharedRangeAndDropsIt", () => {
    const { result } = renderHook(() => usePick(timePick, "window"), {
      wrapper: at(`?range=3h&around=x&window=${encodeURIComponent(timePick.write({ from, to }))}&sort=p95.desc`),
    });

    act(() => result.current.asRange());

    const search = new URLSearchParams(screen.getByTestId("search").textContent ?? "");
    expect(search.get("from")).toBe(from);
    expect(search.get("to")).toBe(to);
    expect(search.has("range")).toBe(false);
    expect(search.has("around")).toBe(false);
    expect(search.has("window")).toBe(false);
    expect(search.get("sort")).toBe("p95.desc");
  });

  it("usePick_WithinAWindowItOverlaps_KeepsThePick", () => {
    // The window starts inside the pick, as a heat map's first aligned cell starts a little before a preset's start.
    const within = { from: "2026-11-26T14:00:00.000Z", to: "2026-11-26T17:00:00.000Z" };
    const { result } = renderHook(() => usePick(timePick, "pick", { within }), {
      wrapper: at(`?range=3h&pick=${encodeURIComponent(timePick.write({ from, to }))}`),
    });

    expect(result.current.pick).toEqual({ from, to });
    expect(screen.getByTestId("search").textContent).toContain("pick=");
  });

  it("usePick_OutsideTheWindow_IsNoPickAndLeavesTheAddress", () => {
    // Picked in a wider range, then the range went back to the last hour.
    const within = { from: "2026-11-26T16:00:00.000Z", to: "2026-11-26T17:00:00.000Z" };
    const { result } = renderHook(() => usePick(timePick, "pick", { within }), {
      wrapper: at(`?range=1h&pick=${encodeURIComponent(timePick.write({ from, to }))}&sort=p95.desc`),
    });

    expect(result.current.pick).toBeNull();
    expect(screen.getByTestId("search").textContent).toBe("?range=1h&sort=p95.desc");
  });

  it("usePick_WindowNotKnownYet_KeepsThePick", () => {
    const { result } = renderHook(() => usePick(timePick, "pick", { within: null }), {
      wrapper: at(`?pick=${encodeURIComponent(timePick.write({ from, to }))}`),
    });

    expect(result.current.pick).toEqual({ from, to });
  });

  it("PickChip_Buttons_ClearThePickAndUseItAsRange", () => {
    const cleared = vi.fn();
    const ranged = vi.fn();
    render(<PickChip label="13:40–14:30 · 1–5 s" onClear={cleared} onUseAsRange={ranged} />);

    fireEvent.click(screen.getByRole("button", { name: "Clear the pick 13:40–14:30 · 1–5 s" }));
    fireEvent.click(screen.getByRole("button", { name: "Use as range" }));

    expect(cleared).toHaveBeenCalled();
    expect(ranged).toHaveBeenCalled();
  });
});
