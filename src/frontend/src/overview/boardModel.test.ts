import { describe, expect, it } from "vitest";

import type { OverviewTile, OverviewTileKind } from "../api/types";
import {
  addTile,
  moveTile,
  readsOf,
  removeTile,
  resizeTile,
  sameBoard,
  setTileHeight,
  simpleBoard,
  veyraBoard,
  tilesToAdd,
} from "./boardModel";

const board: OverviewTile[] = [
  { tile: "figures", size: "full" },
  { tile: "needs", size: "small" },
  { tile: "activity", size: "wide" },
];

const collectors: OverviewTileKind = {
  id: "collectors",
  sizes: ["small", "medium", "wide"],
  advancedOnly: true,
  heights: ["quarter", "third", "half", "twoThirds", "threeQuarters", "page"],
};

const catalog: OverviewTileKind[] = [
  { id: "figures", sizes: ["full", "medium"], advancedOnly: false, heights: [] },
  { id: "needs", sizes: ["small", "medium", "tall"], advancedOnly: false, heights: collectors.heights },
  {
    id: "activity",
    sizes: ["small", "medium", "wide", "full", "large"],
    advancedOnly: false,
    heights: collectors.heights,
  },
  collectors,
];

describe("moveTile", () => {
  it("moves a tile one place earlier or later", () => {
    expect(moveTile(board, 2, -1).map((tile) => tile.tile)).toEqual(["figures", "activity", "needs"]);
    expect(moveTile(board, 0, 1).map((tile) => tile.tile)).toEqual(["needs", "figures", "activity"]);
  });

  it("leaves the board as it is at either end", () => {
    expect(moveTile(board, 0, -1)).toBe(board);
    expect(moveTile(board, 2, 1)).toBe(board);
  });
});

describe("resizeTile, removeTile, addTile", () => {
  it("changes one tile's size", () => {
    expect(resizeTile(board, 1, "tall")[1]).toEqual({ tile: "needs", size: "tall" });
  });

  it("sets one tile's height as a share of the page, and clears it back to its row's (VEY-148)", () => {
    const half = setTileHeight(board, 1, "half");

    expect(half[1]).toEqual({ tile: "needs", size: "small", height: "half" });
    expect(setTileHeight(half, 1, null)[1]).toEqual({ tile: "needs", size: "small" });
    expect(half[0]).toBe(board[0]);
  });

  it("removes one tile", () => {
    expect(removeTile(board, 0).map((tile) => tile.tile)).toEqual(["needs", "activity"]);
  });

  it("adds a tile at the end at its first size", () => {
    expect(addTile(board, collectors)).toEqual([...board, { tile: "collectors", size: "small" }]);
  });
});

describe("tilesToAdd", () => {
  it("lists the tiles of the catalogue not on the board, in catalogue order", () => {
    expect(tilesToAdd(board, catalog).map((kind) => kind.id)).toEqual(["collectors"]);
  });
});

describe("readsOf", () => {
  it("names the tiles whose parts the Overview read builds", () => {
    expect(readsOf(board)).toEqual(["figures", "needs", "activity"]);
  });
});

describe("sameBoard", () => {
  it("compares tiles and sizes in order", () => {
    expect(sameBoard(board, [...board])).toBe(true);
    expect(sameBoard(board, resizeTile(board, 1, "tall"))).toBe(false);
    expect(sameBoard(board, moveTile(board, 1, 1))).toBe(false);
  });

  it("compares heights too, a missing height the same as none (VEY-148)", () => {
    expect(sameBoard(board, setTileHeight(board, 1, "page"))).toBe(false);
    expect(
      sameBoard(
        board,
        board.map((tile) => ({ ...tile, height: null })),
      ),
    ).toBe(true);
  });
});

describe("simpleBoard", () => {
  it("holds one list of what needs you across every kind, the whole width, under the headline (ADR 0082)", () => {
    expect(simpleBoard).toEqual([{ tile: "needsYou", size: "full" }]);
  });

  it("leaves the three inventory tables to the Advanced board (ADR 0082)", () => {
    const simple = simpleBoard.map((tile) => tile.tile);

    for (const table of ["applications", "infrastructure", "databases"] as const) {
      expect(simple).not.toContain(table);
      expect(veyraBoard.map((tile) => tile.tile)).toContain(table);
    }
  });
});

describe("veyraBoard", () => {
  it("opens with the map and the checks, then the three kinds of thing (ADR 0081)", () => {
    expect(veyraBoard.map((tile) => [tile.tile, tile.size])).toEqual([
      ["topology", "large"],
      ["uptime", "tall"],
      ["databases", "small"],
      ["applications", "small"],
      ["infrastructure", "small"],
    ]);
  });
});

describe("pinned log groups", () => {
  const pinned: OverviewTileKind = {
    id: "logGroups",
    sizes: ["medium", "small", "wide", "full"],
    advancedOnly: false,
    heights: collectors.heights,
    pinned: true,
  };
  const grouping: OverviewTile = { tile: "logGroups", size: "medium", query: "service:orders | count by Tenant" };

  it("tilesToAdd_PinnedKind_IsNotOffered", () => {
    expect(tilesToAdd(board, [...catalog, pinned]).map((kind) => kind.id)).not.toContain("logGroups");
  });

  it("sameBoard_PinnedTilesWithOtherQueries_AreDifferent", () => {
    expect(sameBoard([grouping], [{ ...grouping, query: "| count by env" }])).toBe(false);
    expect(sameBoard([grouping], [{ ...grouping }])).toBe(true);
  });

  it("setTileHeight_PinnedTile_KeepsItsQuery", () => {
    expect(setTileHeight([grouping], 0, "half")).toEqual([{ ...grouping, height: "half" }]);
    expect(setTileHeight([{ ...grouping, height: "half" }], 0, null)).toEqual([grouping]);
  });
});
