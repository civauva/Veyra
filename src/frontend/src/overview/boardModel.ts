import type {
  OverviewTile,
  OverviewTileHeight,
  OverviewTileId,
  OverviewTileKind,
  OverviewTileSize,
} from "../api/types";

/**
 * The Simple view's board (ADR 0046): Veyra's own, never arranged. The figures, what needs you, one chart, and the
 * three lists, as AGENTS.md asks of Simple; no tile about Veyra's own plumbing.
 */
export const simpleBoard: OverviewTile[] = [
  { tile: "figures", size: "full" },
  { tile: "needs", size: "small" },
  { tile: "activity", size: "wide" },
  { tile: "applications", size: "small" },
  { tile: "infrastructure", size: "small" },
  { tile: "databases", size: "small" },
];

/**
 * Veyra's own Advanced board, the server's too: the Overview as it was before tiles, then the dependency map and the
 * data flow. Shown until the layout arrives, and if it cannot be read, so the Overview never waits on its arrangement.
 */
export const veyraBoard: OverviewTile[] = [
  { tile: "figures", size: "full" },
  { tile: "needs", size: "small" },
  { tile: "activity", size: "small" },
  { tile: "ingestion", size: "small" },
  { tile: "applications", size: "small" },
  { tile: "infrastructure", size: "small" },
  { tile: "databases", size: "small" },
  { tile: "pipelines", size: "small" },
  { tile: "hostTrends", size: "small" },
  { tile: "collectors", size: "small" },
  { tile: "topology", size: "fullTall" },
  { tile: "dataFlow", size: "full" },
];

/** Each tile's name, as its heading says it, for Customize and Add a tile. */
export const tileNames: Record<OverviewTileId, string> = {
  figures: "Figures",
  needs: "Needs attention",
  activity: "Request activity",
  ingestion: "Telemetry ingestion",
  applications: "Applications",
  infrastructure: "Infrastructure",
  databases: "SQL Server databases",
  pipelines: "Pipeline executions",
  uptime: "Uptime checks",
  hostTrends: "Host resource trends",
  collectors: "Collector health",
  topology: "Dependency map",
  dataFlow: "Data flow",
  topologyMap: "Topology",
  logGroups: "Log groups",
};

/** Each size in words, with its span, for the size menu. */
export const sizeNames: Record<OverviewTileSize, string> = {
  small: "Small, a third",
  medium: "Medium, half",
  wide: "Wide, two thirds",
  full: "Full width",
  tall: "Tall, a third, two rows",
  large: "Large, two thirds, two rows",
  fullTall: "Full width, two rows",
};

/** Each height in words, for the height menu (ADR 0050). */
export const heightNames: Record<OverviewTileHeight, string> = {
  quarter: "A quarter of the page",
  third: "A third of the page",
  half: "Half the page",
  twoThirds: "Two thirds of the page",
  threeQuarters: "Three quarters of the page",
  page: "The whole page",
};

/**
 * Moves a tile one place earlier or later.
 *
 * @param board - The tiles in board order.
 * @param index - The tile's place.
 * @param by - -1 for earlier, 1 for later.
 * @returns The new board, or the same one when the tile is already at that end.
 */
export function moveTile(board: OverviewTile[], index: number, by: -1 | 1): OverviewTile[] {
  const target = index + by;
  const moving = board[index];
  const other = board[target];

  if (!moving || !other) {
    return board;
  }

  return board.map((tile, at) => (at === index ? other : at === target ? moving : tile));
}

/**
 * Changes one tile's size.
 *
 * @param board - The tiles in board order.
 * @param index - The tile's place.
 * @param size - One of the sizes the tile is made for.
 * @returns The new board.
 */
export function resizeTile(board: OverviewTile[], index: number, size: OverviewTileSize): OverviewTile[] {
  return board.map((tile, at) => (at === index ? { ...tile, size } : tile));
}

/**
 * Changes one tile's height (ADR 0050).
 *
 * @param board - The tiles in board order.
 * @param index - The tile's place.
 * @param height - A share of the page, or null for the height its row gives it.
 * @returns The new board; a tile without a height carries none, as the server stores it.
 */
export function setTileHeight(board: OverviewTile[], index: number, height: OverviewTileHeight | null): OverviewTile[] {
  return board.map((tile, at) => {
    if (at !== index) {
      return tile;
    }

    // A pinned tile keeps its query.
    const rest: OverviewTile = tile.query
      ? { tile: tile.tile, size: tile.size, query: tile.query }
      : { tile: tile.tile, size: tile.size };

    return height ? { ...rest, height } : rest;
  });
}

/**
 * Takes one tile off the board.
 *
 * @param board - The tiles in board order.
 * @param index - The tile's place.
 * @returns The new board.
 */
export function removeTile(board: OverviewTile[], index: number): OverviewTile[] {
  return board.filter((_, at) => at !== index);
}

/**
 * Puts a tile at the end of the board, at its first size.
 *
 * @param board - The tiles in board order.
 * @param kind - The tile and its sizes.
 * @returns The new board.
 */
export function addTile(board: OverviewTile[], kind: OverviewTileKind): OverviewTile[] {
  return [...board, { tile: kind.id, size: kind.sizes[0] ?? "small" }];
}

/**
 * The tiles not on the board, in the catalogue's order, for Add a tile.
 *
 * @param board - The tiles in board order.
 * @param catalog - Every tile.
 * @returns The tiles that may be added.
 */
export function tilesToAdd(board: OverviewTile[], catalog: OverviewTileKind[]): OverviewTileKind[] {
  const on = new Set(board.map((tile) => tile.tile));

  // A pinned tile is added from the screen it shows, with its query, not here.
  return catalog.filter((kind) => !on.has(kind.id) && !kind.pinned);
}

/**
 * The tiles to name in the Overview's read, so the server builds only their parts (ADR 0046).
 *
 * @param board - The tiles in board order.
 * @returns Their IDs, in board order.
 */
export function readsOf(board: OverviewTile[]): OverviewTileId[] {
  return board.map((tile) => tile.tile);
}

/**
 * Whether two boards hold the same tiles at the same sizes in the same order, so Save knows there is a change.
 *
 * @param one - A board.
 * @param other - Another board.
 * @returns True when they are the same.
 */
export function sameBoard(one: OverviewTile[], other: OverviewTile[]): boolean {
  return (
    one.length === other.length &&
    one.every(
      (tile, at) =>
        tile.tile === other[at]?.tile &&
        tile.size === other[at]?.size &&
        (tile.height ?? null) === (other[at]?.height ?? null) &&
        (tile.query ?? null) === (other[at]?.query ?? null),
    )
  );
}
