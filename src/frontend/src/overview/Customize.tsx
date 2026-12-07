import { useState, type DragEvent } from "react";

import type { OverviewTile, OverviewTileHeight, OverviewTileKind, OverviewTileSize } from "../api/types";
import { HelpTip } from "../ui/HelpTip";
import { heightNames, sizeNames, tileNames } from "./boardModel";

/** Props for {@link CustomizeBar}. */
export interface CustomizeBarProps {
  /** How many tiles the board holds now. */
  count: number;
  /** The most tiles a board holds. */
  most: number;
  /** Whether the board differs from the one saved. */
  changed: boolean;
  /** Whether a save is under way. */
  saving: boolean;
  /** Why the latest save failed, or null. */
  error: string | null;
  /** Whether the person is an Admin, who may also save the board for everyone. */
  admin: boolean;
  /** Whether the person has a board of their own, which Reset drops. */
  own: boolean;
  /** Leaves Customize, dropping the changes. */
  onCancel: () => void;
  /** Saves the board as the person's own. */
  onSave: () => void;
  /** Saves the board as everyone's default. */
  onSaveDefault: () => void;
  /** Drops the person's own board, so they see the default again. */
  onReset: () => void;
}

/**
 * The bar Customize puts in the Overview's header (ADR 0046): how many tiles the board holds, Reset to the default,
 * Cancel, Save, and for Admins Save for everyone. A refused save says why beside the buttons.
 *
 * @param props - The board's state and what each button does.
 * @returns The bar.
 */
export function CustomizeBar(props: CustomizeBarProps) {
  const { count, most, changed, saving, error, admin, own } = props;

  return (
    <div className="ov-customize-bar" role="toolbar" aria-label="Customize the Overview">
      <span className="ov-customize-count">
        Customizing your board · {count} of {most} tiles
      </span>
      <HelpTip label="Customize">
        Pick each tile's size from the sizes it is made for, move tiles earlier or later, remove them, and add others.
        Save keeps the board for you on every device; an Admin can also save it for everyone without a board of their
        own.
      </HelpTip>
      {error && (
        <span className="ov-customize-error" role="alert">
          {error}
        </span>
      )}
      <div className="ov-customize-actions">
        {own && (
          <button type="button" className="button" disabled={saving} onClick={props.onReset}>
            Reset to the default
          </button>
        )}
        <button type="button" className="button" disabled={saving} onClick={props.onCancel}>
          Cancel
        </button>
        {admin && (
          <button type="button" className="button" disabled={saving || count === 0} onClick={props.onSaveDefault}>
            Save for everyone
          </button>
        )}
        <button
          type="button"
          className="button primary"
          disabled={saving || count === 0 || !changed}
          onClick={props.onSave}
        >
          {saving ? "Saving…" : "Save"}
        </button>
      </div>
    </div>
  );
}

/** Props for {@link TileTools}. */
export interface TileToolsProps {
  /** The tile, its size, and its height. */
  tile: OverviewTile;
  /** Its place on the board. */
  index: number;
  /** How many tiles the board holds. */
  count: number;
  /** The sizes the tile is made for. */
  sizes: OverviewTileSize[];
  /** The heights it may have as a share of the page; none for a tile that fits its content (ADR 0050). */
  heights: OverviewTileHeight[];
  /** Changes its size. */
  onResize: (size: OverviewTileSize) => void;
  /** Changes its height, or gives it back the height of its row with null. */
  onHeight: (height: OverviewTileHeight | null) => void;
  /** Moves it one place earlier or later. */
  onMove: (by: -1 | 1) => void;
  /** Moves it to another tile's place, when it is dragged there. */
  onDrop: (from: number) => void;
  /** Takes it off the board. */
  onRemove: () => void;
}

/** The kind of data a dragged tile carries, so a drop elsewhere on the page is not mistaken for one. */
const dragType = "application/x-veyra-tile";

/**
 * What Customize draws over a tile (ADR 0046): its name, a menu of the sizes it is made for, a menu of its heights as
 * a share of the page (ADR 0050), Move earlier and Move later, and Remove. Every control is a button or a menu the keyboard reaches; dragging the tile onto another is only
 * a faster way to move it. The tile under it stays drawn at its new size, so the board shows what Save keeps.
 *
 * @param props - The tile, its sizes, and what each control does.
 * @returns The tools.
 */
export function TileTools({
  tile,
  index,
  count,
  sizes,
  heights,
  onResize,
  onHeight,
  onMove,
  onDrop,
  onRemove,
}: TileToolsProps) {
  // A pinned tile is named by its query too, so two of them can be told apart.
  const name = tile.query ? `${tileNames[tile.tile]}: ${tile.query}` : tileNames[tile.tile];
  const [over, setOver] = useState(false);

  const drop = (event: DragEvent) => {
    event.preventDefault();
    setOver(false);

    const from = Number(event.dataTransfer.getData(dragType));

    if (Number.isInteger(from) && from !== index) {
      onDrop(from);
    }
  };

  return (
    <div
      className={over ? "ov-tile-tools over" : "ov-tile-tools"}
      role="group"
      aria-label={`${name}, tile ${index + 1} of ${count}`}
      draggable
      onDragStart={(event) => {
        event.dataTransfer.setData(dragType, String(index));
        event.dataTransfer.effectAllowed = "move";
      }}
      onDragOver={(event) => {
        if (event.dataTransfer.types.includes(dragType)) {
          event.preventDefault();
          setOver(true);
        }
      }}
      onDragLeave={() => setOver(false)}
      onDrop={drop}
    >
      <div className="ov-tile-tools-bar">
        <span className="ov-tile-grip" aria-hidden="true">
          ⠿
        </span>
        <b>{name}</b>
        {/* The controls stay together, so a narrow tile puts them on a line of their own under its name. */}
        <span className="ov-tile-controls">
          <label className="ov-tile-size">
            <span className="visually-hidden">Size of {name}</span>
            <select value={tile.size} onChange={(event) => onResize(event.target.value as OverviewTileSize)}>
              {sizes.map((size) => (
                <option key={size} value={size}>
                  {sizeNames[size]}
                </option>
              ))}
            </select>
          </label>
          {heights.length > 0 && (
            <label className="ov-tile-size">
              <span className="visually-hidden">Height of {name}</span>
              <select
                value={tile.height ?? ""}
                onChange={(event) => onHeight((event.target.value || null) as OverviewTileHeight | null)}
              >
                <option value="">Row height</option>
                {heights.map((height) => (
                  <option key={height} value={height}>
                    {heightNames[height]}
                  </option>
                ))}
              </select>
            </label>
          )}
          <button
            type="button"
            className="ov-tile-icon"
            aria-label={`Move ${name} earlier`}
            title="Move earlier"
            disabled={index === 0}
            onClick={() => onMove(-1)}
          >
            ‹
          </button>
          <button
            type="button"
            className="ov-tile-icon"
            aria-label={`Move ${name} later`}
            title="Move later"
            disabled={index === count - 1}
            onClick={() => onMove(1)}
          >
            ›
          </button>
          <button
            type="button"
            className="ov-tile-icon remove"
            aria-label={`Remove ${name}`}
            title="Remove"
            onClick={onRemove}
          >
            ✕
          </button>
        </span>
      </div>
    </div>
  );
}

/** Props for {@link AddTiles}. */
export interface AddTilesProps {
  /** The tiles not on the board, with their sizes. */
  kinds: OverviewTileKind[];
  /** Whether the board holds as many tiles as it may. */
  full: boolean;
  /** Puts a tile at the end of the board, at its first size. */
  onAdd: (kind: OverviewTileKind) => void;
}

/**
 * The tiles not on the board, each a button that adds it at the end at its first size (ADR 0046).
 *
 * @param props - The tiles, whether the board is full, and what a button does.
 * @returns The list.
 */
export function AddTiles({ kinds, full, onAdd }: AddTilesProps) {
  return (
    <section className="ov-add" aria-label="Add a tile">
      <h2>Add a tile</h2>
      {kinds.length === 0 ? (
        <p className="ov-add-none">Every tile is on the board.</p>
      ) : (
        <ul>
          {kinds.map((kind) => (
            <li key={kind.id}>
              <button type="button" disabled={full} onClick={() => onAdd(kind)}>
                <b>{tileNames[kind.id]}</b>
                <small>{kind.sizes.join(" · ")}</small>
              </button>
            </li>
          ))}
        </ul>
      )}
      {full && <p className="ov-add-none">The board holds as many tiles as it may.</p>}
    </section>
  );
}
