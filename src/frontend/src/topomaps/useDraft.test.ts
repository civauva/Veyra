import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { productionMap } from "./testTopologyMaps";
import { moveBlock } from "./topologyMapModel";
import { useDraft } from "./useDraft";

describe("useDraft", () => {
  it("useDraft_Started_IsNotDirty", () => {
    const { result } = renderHook(() => useDraft());

    act(() => result.current.start(productionMap));

    expect(result.current.map).toBe(productionMap);
    expect(result.current.dirty).toBe(false);
    expect(result.current.canUndo).toBe(false);
  });

  it("useDraft_ChangeThenUndoToTheStart_IsNotDirtyAgain", () => {
    const { result } = renderHook(() => useDraft());

    act(() => result.current.start(productionMap));
    act(() => result.current.change((map) => moveBlock(map, "web", 8, 0)));
    act(() => result.current.change((map) => moveBlock(map, "web", 8, 0)));

    expect(result.current.dirty).toBe(true);

    act(() => result.current.undo());
    expect(result.current.dirty).toBe(true);

    act(() => result.current.undo());
    expect(result.current.dirty).toBe(false);
    expect(result.current.canRedo).toBe(true);

    act(() => result.current.redo());
    expect(result.current.dirty).toBe(true);
  });

  it("useDraft_ChangeThatChangesNothing_IsNotAStep", () => {
    const { result } = renderHook(() => useDraft());

    act(() => result.current.start(productionMap));
    act(() => result.current.change((map) => map));

    expect(result.current.dirty).toBe(false);
    expect(result.current.canUndo).toBe(false);
  });

  it("useDraft_Stopped_IsNotDirty", () => {
    const { result } = renderHook(() => useDraft());

    act(() => result.current.start(productionMap));
    act(() => result.current.change((map) => moveBlock(map, "web", 8, 0)));
    act(() => result.current.start(null));

    expect(result.current.map).toBeNull();
    expect(result.current.dirty).toBe(false);
  });
});

describe("useDraft cost", () => {
  it("useDraft_Dirty_DoesNotSerialiseTheMaps", () => {
    const { result } = renderHook(() => useDraft());
    const stringify = vi.spyOn(JSON, "stringify");

    try {
      act(() => result.current.start(productionMap));
      act(() => result.current.change((map) => moveBlock(map, "web", 8, 0)));

      expect(result.current.dirty).toBe(true);
      expect(stringify).not.toHaveBeenCalled();
    } finally {
      stringify.mockRestore();
    }
  });
});
