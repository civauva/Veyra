import { describe, expect, it } from "vitest";

import type { OverviewTile, OverviewTileKind } from "../api/types";
import { addTile, moveTile, readsOf, removeTile, resizeTile, sameBoard, simpleBoard, tilesToAdd } from "./boardModel";

const board: OverviewTile[] = [
  { tile: "figures", size: "full" },
  { tile: "needs", size: "small" },
  { tile: "activity", size: "wide" },
];

const collectors: OverviewTileKind = { id: "collectors", sizes: ["small", "medium", "wide"], advancedOnly: true };

const catalog: OverviewTileKind[] = [
  { id: "figures", sizes: ["full", "medium"], advancedOnly: false },
  { id: "needs", sizes: ["small", "medium", "tall"], advancedOnly: false },
  { id: "activity", sizes: ["small", "medium", "wide", "full", "large"], advancedOnly: false },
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
});

describe("simpleBoard", () => {
  it("holds no Advanced tile and at most one chart", () => {
    expect(simpleBoard.map((tile) => tile.tile)).toEqual([
      "figures",
      "needs",
      "activity",
      "applications",
      "infrastructure",
      "databases",
    ]);
  });
});
