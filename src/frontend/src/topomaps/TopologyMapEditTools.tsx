import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";

import type { TopologyMapDocument } from "../api/types";
import { TopologyIcon } from "../topology/TopologyParts";
import { blockRect, extentOf } from "./topologyMapModel";
import { findBlocks, sizeOf, type Picked } from "./topologyMapTools";

/*
 * The editing tools around a topology map's canvas (ADR 0080): the selection strip, the right-click menu, Find, the
 * minimap, and the sheet of shortcuts. They only say what the person asked for; the page makes each change on the
 * draft, so every one is a step of Undo.
 */

/** What the selection strip and the right-click menu ask the page to do. */
export type MapAction =
  | "align-left"
  | "align-center"
  | "align-right"
  | "align-top"
  | "align-middle"
  | "align-bottom"
  | "distribute-horizontal"
  | "distribute-vertical"
  | "same-size"
  | "put-in-zone"
  | "fit-zone"
  | "select-contents"
  | "neighbours"
  | "duplicate"
  | "copy"
  | "paste"
  | "pin"
  | "unpin"
  | "delete"
  | "select-all"
  | "add-block"
  | "add-zone";

/** The small pictures of the editing bar, 16 by 16, drawn with a stroke. */
const pictures: Record<string, ReactNode> = {
  "align-left": <path d="M2.5 2v12M4.5 4.5h8M4.5 9.5h5" />,
  "align-center": <path d="M8 2v12M3.5 4.5h9M5 9.5h6" />,
  "align-right": <path d="M13.5 2v12M3.5 4.5h8M6.5 9.5h5" />,
  "align-top": <path d="M2 2.5h12M4.5 4.5v8M9.5 4.5v5" />,
  "align-middle": <path d="M2 8h12M4.5 3.5v9M9.5 5v6" />,
  "align-bottom": <path d="M2 13.5h12M4.5 3.5v8M9.5 6.5v5" />,
  "distribute-horizontal": <path d="M2 3v10M14 3v10M6.5 5v6M9.5 5v6" />,
  "distribute-vertical": <path d="M3 2h10M3 14h10M5 6.5h6M5 9.5h6" />,
  "same-size": <path d="M2.5 3.5h5v5h-5zM9 3.5h5v5H9zM2.5 12.5h11M2.5 11v3M13.5 11v3" />,
  "put-in-zone": <path d="M2 4V2h2M12 2h2v2M14 12v2h-2M4 14H2v-2M5.5 6h5v4h-5z" />,
  "fit-zone": <path d="M2 2h12v12H2zM5 5h6v6H5zM2 2l3 3M14 2l-3 3M14 14l-3-3M2 14l3-3" />,
  duplicate: <path d="M5.5 5.5h8v8h-8zM10.5 5.5v-3h-8v8h3" />,
  paste: <path d="M5 3H3.5v11h9V3H11M5.5 2h5v2.5h-5z" />,
  pin: <path d="M6 2h4l-.6 4.2 2.6 2.6H4l2.6-2.6zM8 8.8V14" />,
  delete: <path d="M2.5 4h11M6 4V2.5h4V4M4 4l.7 9.5h6.6L12 4M6.8 6.5v5M9.2 6.5v5" />,
  block: <path d="M2.5 4h11v8h-11zM8 6v4M6 8h4" />,
  zone: <path d="M2 2.5h12v11H2zM4.5 1v3" strokeDasharray="2.4 1.8" />,
  line: <path d="M3 12.5C6 12.5 6 3.5 9.5 3.5H13M11 1.5l2 2-2 2M2 12.5h1" />,
  group: <path d="M1.5 1.5h13v13h-13zM4 4h3.5v3.5H4zM8.5 8.5H12V12H8.5z" strokeDasharray="0" />,
  arrange: <path d="M1.5 2.5h4v3h-4zM10.5 2.5h4v3h-4zM6 10.5h4v3H6zM3.5 5.5v2.5h9V5.5M8 8v2.5" />,
  detect: <path d="M7 2.5a4.5 4.5 0 1 0 0 9 4.5 4.5 0 0 0 0-9zM10.3 10.3l3.7 3.7M5 7h4M7 5v4" />,
  undo: <path d="M5.5 3.5L2.5 6.5l3 3M2.5 6.5H10a3.5 3.5 0 0 1 0 7H7" />,
  redo: <path d="M10.5 3.5l3 3-3 3M13.5 6.5H6a3.5 3.5 0 0 0 0 7h3" />,
  keys: <path d="M1.5 4h13v8h-13zM4 6.5h1M7 6.5h2M11 6.5h1M4.5 9.5h7" />,
  chevron: <path d="M4.5 6.5L8 10l3.5-3.5" />,
};

/**
 * One picture of the editing bar.
 *
 * @param props - The picture's name.
 * @param props.name - Which picture.
 * @returns The picture.
 */
export function Picture({ name }: { name: string }) {
  return (
    <svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true" className="tm-tool-picture">
      {pictures[name]}
    </svg>
  );
}

/** One choice of a {@link ToolMenu}. */
export interface ToolMenuItem {
  /** What it is, as `onPick` is given it. */
  id: string;
  /** Its words. */
  label: string;
  /** A line under them on what it does, if any. */
  hint?: string;
  /** A picture before the words, if any. */
  picture?: string;
  /** Whether it can be chosen now. */
  disabled?: boolean;
}

/** Props for {@link ToolMenu}. */
export interface ToolMenuProps {
  /** The button's words. */
  label: string;
  /** The button's picture. */
  picture: string;
  /** Whether the button shows only its picture, its words then only its name and tooltip. */
  compact?: boolean;
  /** The choices. */
  items: ToolMenuItem[];
  /** Whether it can be opened. */
  disabled?: boolean;
  /** Does what a choice asks. */
  onPick: (id: string) => void;
}

/**
 * A button of the editing bar that opens a short menu under it, as Add, Group, and Arrange do. The arrows move
 * between the choices; Escape and a click elsewhere close it, and the focus goes back to the button.
 *
 * @param props - The button and its choices.
 * @returns The button and, when open, its menu.
 */
export function ToolMenu({ label, picture, compact = false, items, disabled = false, onPick }: ToolMenuProps) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLSpanElement | null>(null);
  const button = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!open) {
      return undefined;
    }

    root.current?.querySelector<HTMLButtonElement>("[role=menuitem]")?.focus();
    const onDown = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    };

    document.addEventListener("pointerdown", onDown, true);

    return () => document.removeEventListener("pointerdown", onDown, true);
  }, [open]);

  const close = () => {
    setOpen(false);
    button.current?.focus();
  };

  return (
    <span ref={root} className="tm-menu-anchor">
      <button
        ref={button}
        type="button"
        className={compact ? "tm-bar-button compact" : "tm-bar-button"}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={compact ? label : undefined}
        title={compact ? label : undefined}
        disabled={disabled}
        onClick={() => setOpen((now) => !now)}
      >
        <Picture name={picture} />
        {!compact && label}
        <Picture name="chevron" />
      </button>
      {open && (
        <div
          className="tm-menu below"
          role="menu"
          aria-label={label}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.preventDefault();
              event.stopPropagation();
              close();
            } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
              event.preventDefault();
              const all = [...event.currentTarget.querySelectorAll<HTMLButtonElement>("[role=menuitem]")];
              const now = all.indexOf(document.activeElement as HTMLButtonElement);
              all[(now + (event.key === "ArrowDown" ? 1 : all.length - 1)) % all.length]?.focus();
            }
          }}
        >
          {items.map((item) => (
            <button
              key={item.id}
              type="button"
              role="menuitem"
              className={item.picture ? "tm-menu-item with-picture" : "tm-menu-item"}
              disabled={item.disabled}
              onClick={() => {
                close();
                onPick(item.id);
              }}
            >
              {item.picture && <Picture name={item.picture} />}
              <span>
                {item.label}
                {item.hint && <small>{item.hint}</small>}
              </span>
            </button>
          ))}
        </div>
      )}
    </span>
  );
}

/** Props for {@link SelectionTools}. */
export interface SelectionToolsProps {
  /** The map being edited. */
  map: TopologyMapDocument;
  /** What is selected. */
  picked: Picked;
  /** Whether something was copied, so Paste can be pressed. */
  mayPaste: boolean;
  /** Does what a button asks. */
  onAction: (action: MapAction) => void;
}

/**
 * The part of the editing bar for what is selected (ADR 0080): how many, and what can be done to them: line up,
 * spread evenly, make the same size, put in a zone, fit a zone, duplicate, paste, keep in place, delete. With nothing
 * selected it says how to select. It sits in the bar, so it never covers the map (ADR 0048).
 *
 * @param props - The map, the selection, and what a button does.
 * @returns The tools.
 */
export function SelectionTools({ map, picked, mayPaste, onAction }: SelectionToolsProps) {
  const items = picked.blocks.length + picked.zones.length;
  const count = sizeOf(picked);
  const pinned =
    picked.blocks.length > 0 && picked.blocks.every((id) => map.blocks.find((one) => one.id === id)?.pinned);
  const button = (action: MapAction, label: string, enabled: boolean, picture: string = action, pressed?: boolean) => (
    <button
      key={action}
      type="button"
      className="tm-tool"
      aria-label={label}
      aria-pressed={pressed}
      title={label}
      disabled={!enabled}
      onClick={() => onAction(action)}
    >
      <Picture name={picture} />
    </button>
  );

  if (count === 0) {
    return (
      <div className="tm-selection empty" role="group" aria-label="What is selected">
        <span className="tm-faint">Nothing selected. Click, Shift-click, or drag a box to select.</span>
        {mayPaste && button("paste", "Paste", true)}
      </div>
    );
  }

  return (
    <div className="tm-selection" role="group" aria-label="What is selected">
      <span className="tm-selection-count" aria-live="polite">
        {count} selected
      </span>
      {items > 1 && (
        <ToolMenu
          label="Line up"
          picture="align-left"
          items={[
            { id: "align-left", label: "Line up the left edges", picture: "align-left" },
            { id: "align-center", label: "Line up the centres across", picture: "align-center" },
            { id: "align-right", label: "Line up the right edges", picture: "align-right" },
            { id: "align-top", label: "Line up the top edges", picture: "align-top" },
            { id: "align-middle", label: "Line up the middles down", picture: "align-middle" },
            { id: "align-bottom", label: "Line up the bottom edges", picture: "align-bottom" },
            {
              id: "distribute-horizontal",
              label: "Spread evenly across",
              picture: "distribute-horizontal",
              disabled: items < 3,
            },
            {
              id: "distribute-vertical",
              label: "Spread evenly down",
              picture: "distribute-vertical",
              disabled: items < 3,
            },
            {
              id: "same-size",
              label: "Same size as the first selected",
              picture: "same-size",
              disabled: picked.blocks.length < 2,
            },
          ]}
          onPick={(id) => onAction(id as MapAction)}
        />
      )}
      <span className="tm-tool-run">
        {button("put-in-zone", "Put in a zone", items > 0)}
        {picked.zones.length === 1 && items === 1 && button("fit-zone", "Fit the zone", true)}
        {button("duplicate", "Duplicate", items > 0)}
        {mayPaste && button("paste", "Paste", true)}
        {picked.blocks.length > 0 &&
          button(pinned ? "unpin" : "pin", pinned ? "Let it move" : "Keep in place", true, "pin", pinned)}
        {button("delete", "Delete", true)}
      </span>
    </div>
  );
}

/** Where the right-click menu opens and on what. */
export interface MenuAt {
  /** What was right-clicked: a block, a zone, or the map itself. */
  target: { kind: "block" | "zone"; id: string } | null;
  /** Where on the screen, in CSS pixels. */
  x: number;
  /** Where on the screen, in CSS pixels. */
  y: number;
}

/** Props for {@link MapContextMenu}. */
export interface MapContextMenuProps {
  /** Where it opens and on what. */
  at: MenuAt;
  /** The selection, after the right-click selected what it was on. */
  picked: Picked;
  /** Whether something was copied, so Paste can be pressed. */
  mayPaste: boolean;
  /** Whether the item right-clicked is linked, so its neighbours can be brought in. */
  linked: boolean;
  /** Whether the block right-clicked is kept in place. */
  pinned: boolean;
  /** Does what an item asks. */
  onAction: (action: MapAction) => void;
  /** Closes the menu. */
  onClose: () => void;
}

/**
 * The menu a right-click opens in edit mode (ADR 0080): what can be done to the block, the zone, or the map under the
 * pointer. The arrows move between its items, Escape and a click elsewhere close it.
 *
 * @param props - Where, on what, and what an item does.
 * @returns The menu.
 */
export function MapContextMenu({ at, picked, mayPaste, linked, pinned, onAction, onClose }: MapContextMenuProps) {
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    ref.current?.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus();

    const onDown = (event: PointerEvent) => {
      if (!ref.current?.contains(event.target as Node)) {
        onClose();
      }
    };

    document.addEventListener("pointerdown", onDown, true);

    return () => document.removeEventListener("pointerdown", onDown, true);
  }, [onClose]);

  const many = sizeOf(picked) > 1;
  const items: { action: MapAction; label: string; enabled?: boolean; danger?: boolean }[] =
    at.target === null
      ? [
          { action: "add-block", label: "Add a block" },
          { action: "add-zone", label: "Add a zone" },
          { action: "paste", label: "Paste", enabled: mayPaste },
          { action: "select-all", label: "Select all" },
        ]
      : at.target.kind === "zone"
        ? [
            { action: "fit-zone", label: "Fit to what it holds", enabled: !many },
            { action: "select-contents", label: "Select what it holds" },
            { action: "duplicate", label: "Duplicate" },
            { action: "copy", label: "Copy" },
            { action: "put-in-zone", label: "Put in a zone" },
            { action: "delete", label: many ? "Delete the selection" : "Delete the zone", danger: true },
          ]
        : [
            { action: "neighbours", label: "Bring in its neighbours", enabled: linked && !many },
            { action: "duplicate", label: "Duplicate" },
            { action: "copy", label: "Copy" },
            { action: "put-in-zone", label: "Put in a zone" },
            {
              action: pinned ? "unpin" : "pin",
              label: pinned ? "Let it move when arranging" : "Keep in place when arranging",
            },
            { action: "delete", label: many ? "Delete the selection" : "Delete the block", danger: true },
          ];

  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      onClose();

      return;
    }

    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const buttons = [...event.currentTarget.querySelectorAll<HTMLButtonElement>("button:not(:disabled)")];
      const now = buttons.indexOf(document.activeElement as HTMLButtonElement);
      buttons[(now + (event.key === "ArrowDown" ? 1 : buttons.length - 1)) % buttons.length]?.focus();
    }
  };

  // Kept inside the window, as a right-click near its edge would put the menu past it.
  const left = Math.max(4, Math.min(at.x, window.innerWidth - 240));
  const top = Math.max(4, Math.min(at.y, window.innerHeight - items.length * 34 - 16));

  return (
    <div
      ref={ref}
      className="tm-menu"
      role="menu"
      aria-label={at.target === null ? "The map" : at.target.kind === "zone" ? "The zone" : "The block"}
      style={{ left, top }}
      onKeyDown={onKeyDown}
    >
      {items.map((item) => (
        <button
          key={item.action}
          type="button"
          role="menuitem"
          className={item.danger ? "tm-menu-item danger" : "tm-menu-item"}
          disabled={item.enabled === false}
          onClick={() => {
            onAction(item.action);
            onClose();
          }}
        >
          {item.label}
        </button>
      ))}
    </div>
  );
}

/** Props for {@link FindBox}. */
export interface FindBoxProps {
  /** The map to look in. */
  map: TopologyMapDocument;
  /** Selects a block found and brings it into view. */
  onFound: (block: string) => void;
  /** Closes the box. */
  onClose: () => void;
}

/**
 * Find a block by its name (Ctrl+F on the map): the blocks whose names hold what is typed, the first selected with
 * Enter and the arrows going through the rest.
 *
 * @param props - The map and what a block found does.
 * @returns The box.
 */
export function FindBox({ map, onFound, onClose }: FindBoxProps) {
  const [text, setText] = useState("");
  const [at, setAt] = useState(0);
  const found = findBlocks(map, text);

  return (
    <div className="tm-find" role="search" aria-label="Find a block">
      <TopologyIcon name="search" size={13} />
      <input
        // A search box opened on purpose takes the focus, as a browser's own Find does.
        autoFocus
        aria-label="Find a block by name"
        placeholder="Find a block"
        value={text}
        onChange={(event) => {
          setText(event.target.value);
          setAt(0);
        }}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            onClose();
          } else if (event.key === "Enter" || event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();

            if (found.length === 0) {
              return;
            }

            const next =
              event.key === "ArrowUp"
                ? (at - 1 + found.length) % found.length
                : event.key === "ArrowDown"
                  ? (at + 1) % found.length
                  : at;
            setAt(next);
            const block = found[next];

            if (block) {
              onFound(block.id);
            }
          }
        }}
      />
      <span className="tm-faint" aria-live="polite">
        {text.trim() === "" ? "" : found.length === 0 ? "None" : `${Math.min(at + 1, found.length)} of ${found.length}`}
      </span>
      <button type="button" className="tm-close" aria-label="Close Find" onClick={onClose}>
        <TopologyIcon name="close" size={11} />
      </button>
    </div>
  );
}

/** Props for {@link MiniMap}. */
export interface MiniMapProps {
  /** The map. */
  map: TopologyMapDocument;
  /** What is selected, drawn in the accent. */
  picked: Picked;
  /** The part of the map in view, in map units, or null before the canvas is measured. */
  view: { x: number; y: number; width: number; height: number } | null;
  /** Brings a point of the map, in map units, to the middle of the view. */
  onGo: (point: { x: number; y: number }) => void;
}

/** The minimap's width in CSS pixels. */
const miniWidth = 180;

/**
 * The whole map small, with the part in view outlined: a click or a drag brings that part of the map into view. It
 * sits in the canvas's foot, never over the map (ADR 0048).
 *
 * @param props - The map, the view, and what a click does.
 * @returns The minimap.
 */
export function MiniMap({ map, picked, view, onGo }: MiniMapProps) {
  const extent = extentOf(map);
  const scale = miniWidth / Math.max(extent.width, 1);
  const height = Math.max(40, Math.min(140, extent.height * scale));
  const fit = Math.min(scale, height / Math.max(extent.height, 1));
  const pressing = useRef(false);

  const go = (event: { clientX: number; clientY: number; currentTarget: SVGSVGElement }) => {
    const box = event.currentTarget.getBoundingClientRect();
    onGo({ x: (event.clientX - box.left) / fit, y: (event.clientY - box.top) / fit });
  };

  return (
    <svg
      className="tm-mini"
      width={miniWidth}
      height={height}
      role="img"
      aria-label="Minimap: click, or use the arrow keys, to bring that part of the map into view"
      // Focusable, so the arrows move the view a quarter of it at a time, as a drag on it does.
      tabIndex={0}
      onKeyDown={(event) => {
        const steps: Record<string, [number, number]> = {
          ArrowLeft: [-1, 0],
          ArrowRight: [1, 0],
          ArrowUp: [0, -1],
          ArrowDown: [0, 1],
        };
        const step = steps[event.key];

        if (!step || !view) {
          return;
        }

        event.preventDefault();
        event.stopPropagation();
        onGo({
          x: view.x + view.width / 2 + (step[0] * view.width) / 4,
          y: view.y + view.height / 2 + (step[1] * view.height) / 4,
        });
      }}
      onPointerDown={(event) => {
        pressing.current = true;
        event.currentTarget.setPointerCapture?.(event.pointerId);
        go(event);
      }}
      onPointerMove={(event) => {
        if (pressing.current) {
          go(event);
        }
      }}
      onPointerUp={() => {
        pressing.current = false;
      }}
    >
      {map.zones.map((zone) => (
        <rect
          key={zone.id}
          className={picked.zones.includes(zone.id) ? "zone picked" : "zone"}
          x={zone.x * fit}
          y={zone.y * fit}
          width={zone.width * fit}
          height={zone.height * fit}
          rx={2}
        />
      ))}
      {map.blocks.map((block) => {
        const rect = blockRect(block);

        return (
          <rect
            key={block.id}
            className={picked.blocks.includes(block.id) ? "block picked" : "block"}
            x={rect.x * fit}
            y={rect.y * fit}
            width={Math.max(2, rect.width * fit)}
            height={Math.max(2, rect.height * fit)}
            rx={1}
          />
        );
      })}
      {view && (
        <rect
          className="view"
          x={Math.max(0, view.x * fit)}
          y={Math.max(0, view.y * fit)}
          width={Math.min(miniWidth, view.width * fit)}
          height={Math.min(height, view.height * fit)}
        />
      )}
    </svg>
  );
}

/** The shortcuts of the map, as the sheet lists them. */
export const shortcuts: { keys: string; what: string; editing?: boolean }[] = [
  { keys: "Click", what: "Select a block, a line, or in edit mode a zone's name" },
  { keys: "Shift or Ctrl + click", what: "Add to the selection or take out of it", editing: true },
  { keys: "Drag on empty space", what: "Select what the box catches", editing: true },
  { keys: "Ctrl + A", what: "Select everything", editing: true },
  { keys: "Drag", what: "Move what is selected; it snaps to the grid and other blocks", editing: true },
  { keys: "Alt + drag", what: "Move without snapping", editing: true },
  { keys: "Shift + corner handle", what: "Resize keeping the shape", editing: true },
  { keys: "Arrows", what: "Move by 8; with Shift by 40", editing: true },
  { keys: "Ctrl + C, Ctrl + V", what: "Copy and paste", editing: true },
  { keys: "Ctrl + D", what: "Duplicate", editing: true },
  { keys: "Ctrl + G", what: "Put in a zone", editing: true },
  { keys: "Delete", what: "Take the selection off the map", editing: true },
  { keys: "Ctrl + Z, Ctrl + Shift + Z", what: "Undo and Redo", editing: true },
  { keys: "Ctrl + F", what: "Find a block by name" },
  { keys: "+, −, 0, F", what: "Zoom in, out, to 100%, and fit" },
  { keys: "Escape", what: "Let the selection go, close a menu" },
  { keys: "?", what: "This list" },
];

/** Props for {@link ShortcutSheet}. */
export interface ShortcutSheetProps {
  /** Whether the map is being edited, so the editing shortcuts are listed. */
  editing: boolean;
  /** Closes the sheet. */
  onClose: () => void;
}

/**
 * The sheet of the map's shortcuts, opened with "?" or its button.
 *
 * @param props - Whether editing, and how to close it.
 * @returns The sheet.
 */
export function ShortcutSheet({ editing, onClose }: ShortcutSheetProps) {
  return (
    <div
      className="tm-sheet"
      role="dialog"
      aria-label="Shortcuts"
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.stopPropagation();
          onClose();
        }
      }}
    >
      <div className="tm-side-head">
        <h2 className="tm-side-title">Shortcuts</h2>
        {/* The sheet opened on purpose takes the focus, so Escape closes it at once. */}
        <button type="button" className="tm-close" aria-label="Close the shortcuts" autoFocus onClick={onClose}>
          <TopologyIcon name="close" size={11} />
        </button>
      </div>
      <dl className="tm-keys">
        {shortcuts
          .filter((one) => editing || !one.editing)
          .map((one) => (
            <div key={one.keys}>
              <dt>
                <kbd>{one.keys}</kbd>
              </dt>
              <dd>{one.what}</dd>
            </div>
          ))}
      </dl>
    </div>
  );
}
