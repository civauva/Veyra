import { useEffect, useRef, useState } from "react";

import { arrangeStyles, type ArrangeStyle } from "./topologyArrange";
import { TopologyIcon, type TopologyIconName } from "./TopologyParts";

/** What a click on the map does in edit mode: select blocks and edges, or connect two blocks. */
export type EditTool = "select" | "connect";

/** Props for {@link TopologyEditBar}. */
export interface TopologyEditBarProps {
  /** The tool in use. */
  tool: EditTool;
  /** Picks a tool. */
  onTool: (tool: EditTool) => void;
  /** How many blocks are selected, for Group, Pin, and Hide. */
  selectedBlocks: number;
  /** Whether every selected block is pinned, so Pin unpins them. */
  allPinned: boolean;
  /** Groups the selected blocks into a system. */
  onGroup: () => void;
  /** Pins the selected blocks where they are, or unpins them. */
  onPin: () => void;
  /** Hides the selected blocks. */
  onHide: () => void;
  /**
   * Lays the whole map out again in a style, as one change (VEY-169); without it there is no Arrange, as in the city,
   * whose blocks stand on lots rather than where they are pinned.
   */
  onArrange?: (style: ArrangeStyle) => void;
  /** Whether there is a change to undo. */
  canUndo: boolean;
  /** Whether there is an undone change to redo. */
  canRedo: boolean;
  /** Steps back one change. */
  onUndo: () => void;
  /** Steps forward one undone change. */
  onRedo: () => void;
  /** How many changes are not saved. */
  changes: number;
  /** Whether Save is writing them. */
  saving: boolean;
  /** Why the latest save failed, or null. */
  error: string | null;
  /** Leaves edit mode and drops the changes. */
  onCancel: () => void;
  /** Saves the changes for everyone. */
  onSave: () => void;
  /** True on a phone, where the map is read only: the bar says so and keeps Cancel and Save only. */
  narrow: boolean;
}

/**
 * The bar above the map in edit mode, as the approved mockup draws it: the tools (Select, Connect), what acts on the
 * selection (Group, Pin, Hide), Undo and Redo, the count of changes, Cancel, and Save, with a refused save's reason
 * beside Save. Cancel asks first when there are changes. On a phone it says editing needs a wider screen.
 *
 * @param props - The tool, the selection, the history, and what each button does.
 * @returns The bar.
 */
export function TopologyEditBar(props: TopologyEditBarProps) {
  const { tool, onTool, selectedBlocks, allPinned, changes, saving, error, narrow } = props;
  const [asking, setAsking] = useState(false);
  const cancel = () => {
    if (changes > 0) {
      setAsking(true);
    } else {
      props.onCancel();
    }
  };

  return (
    <div className="topo-editbar" role="toolbar" aria-label="Edit the topology">
      {narrow ? (
        <p className="topo-edit-narrow" role="note">
          <TopologyIcon name="edit" />
          Editing needs a wider screen. Open the map on a tablet or a computer to change it.
        </p>
      ) : (
        <>
          <div className="topo-edit-tools">
            <ToolButton
              icon="cursor"
              label="Select"
              pressed={tool === "select"}
              onClick={() => onTool("select")}
              hint="Select a block or an edge; Shift adds to the selection; drag a block to pin it"
            />
            <ToolButton
              icon="connect"
              label="Connect"
              pressed={tool === "connect"}
              onClick={() => onTool(tool === "connect" ? "select" : "connect")}
              hint="Draw a dependency: pick the block that depends, then the block it depends on"
            />
            <ToolButton
              icon="group"
              label="Group"
              disabled={selectedBlocks === 0}
              onClick={props.onGroup}
              hint="Group the selected blocks into a system"
            />
            <ToolButton
              icon="pin"
              label={allPinned ? "Unpin" : "Pin"}
              disabled={selectedBlocks === 0}
              onClick={props.onPin}
              hint={allPinned ? "Put the selected blocks back in the layout" : "Pin the selected blocks where they are"}
            />
            <ToolButton
              icon="hide"
              label="Hide"
              disabled={selectedBlocks === 0}
              onClick={props.onHide}
              hint="Hide the selected blocks from the map"
            />
            {props.onArrange && <ArrangeMenu onArrange={props.onArrange} />}
          </div>
          <span className="topo-edit-sep" aria-hidden="true" />
          <div className="topo-edit-history">
            <button
              type="button"
              className="topo-edit-icon"
              aria-label="Undo"
              title="Undo (Ctrl+Z)"
              disabled={!props.canUndo}
              onClick={props.onUndo}
            >
              <TopologyIcon name="undo" />
            </button>
            <button
              type="button"
              className="topo-edit-icon"
              aria-label="Redo"
              title="Redo (Ctrl+Y)"
              disabled={!props.canRedo}
              onClick={props.onRedo}
            >
              <TopologyIcon name="redo" />
            </button>
          </div>
        </>
      )}

      <div className="topo-edit-end">
        {error && (
          <span className="topo-edit-error" role="alert">
            {error}
          </span>
        )}
        {asking ? (
          <span className="topo-edit-ask" role="alertdialog" aria-label="Discard the changes?">
            <span>
              Discard {changes} {changes === 1 ? "change" : "changes"}?
            </span>
            <button type="button" className="button" onClick={() => setAsking(false)} autoFocus>
              Keep editing
            </button>
            <button
              type="button"
              className="button danger"
              onClick={() => {
                setAsking(false);
                props.onCancel();
              }}
            >
              Discard
            </button>
          </span>
        ) : (
          <>
            <span className={changes > 0 ? "topo-edit-count some" : "topo-edit-count"} aria-live="polite">
              {changes === 0 ? "No changes" : `${changes} ${changes === 1 ? "change" : "changes"}`}
            </span>
            <button type="button" className="button" onClick={cancel}>
              Cancel
            </button>
            <button
              type="button"
              className="button primary topo-edit-save"
              disabled={saving || changes === 0}
              onClick={props.onSave}
            >
              <TopologyIcon name="save" />
              {saving ? "Saving…" : "Save"}
            </button>
          </>
        )}
      </div>
    </div>
  );
}

/**
 * Arrange and its menu: the map laid out again automatically, as a waterfall, as a star around the selected block, or
 * as a grid (VEY-169). The arrows move between its choices. It closes on a choice, on Escape, which gives the focus
 * back to Arrange, and on a click elsewhere.
 *
 * @param props - What a choice does.
 * @returns The button and, while open, its menu.
 */
function ArrangeMenu({ onArrange }: { onArrange: (style: ArrangeStyle) => void }) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const holder = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) {
      return undefined;
    }

    const onDown = (event: PointerEvent) => {
      if (!holder.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    };

    document.addEventListener("pointerdown", onDown);

    return () => document.removeEventListener("pointerdown", onDown);
  }, [open]);

  return (
    <div
      className="topo-arrange"
      ref={holder}
      onKeyDown={(event) => {
        if (event.key === "Escape" && open) {
          event.preventDefault();
          event.stopPropagation();
          setOpen(false);
          button.current?.focus();
        }

        // The arrows go from one choice to the next, round the menu.
        if ((event.key === "ArrowDown" || event.key === "ArrowUp") && open) {
          const items = [...(holder.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])];
          const at = items.indexOf(document.activeElement as HTMLElement);
          const next = (at + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
          event.preventDefault();
          items[next]?.focus();
        }
      }}
    >
      <button
        ref={button}
        type="button"
        className="topo-edit-tool"
        aria-haspopup="menu"
        aria-expanded={open}
        title="Lay the map out again"
        onClick={() => setOpen((now) => !now)}
      >
        <TopologyIcon name="arrange" />
        Arrange
      </button>
      {open && (
        <div className="topo-arrange-menu" role="menu" aria-label="Arrange the map">
          {arrangeStyles.map((one, index) => (
            <button
              key={one.style}
              type="button"
              role="menuitem"
              // The first choice takes the focus, so the keyboard goes on from the menu.
              autoFocus={index === 0}
              onClick={() => {
                setOpen(false);
                onArrange(one.style);
              }}
            >
              <strong>{one.label}</strong>
              <small>{one.help}</small>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** Props for one of the bar's tool buttons. */
interface ToolButtonProps {
  /** Its picture. */
  icon: TopologyIconName;
  /** Its word. */
  label: string;
  /** What it does, under the pointer. */
  hint: string;
  /** For a tool: whether it is the one in use. */
  pressed?: boolean;
  /** Whether it can be used now. */
  disabled?: boolean;
  /** What it does. */
  onClick: () => void;
}

/** One of the bar's buttons, with its picture and word, pressed while its tool is in use. */
function ToolButton({ icon, label, hint, pressed, disabled = false, onClick }: ToolButtonProps) {
  return (
    <button
      type="button"
      className="topo-edit-tool"
      aria-pressed={pressed}
      disabled={disabled}
      title={hint}
      onClick={onClick}
    >
      <TopologyIcon name={icon} />
      {label}
    </button>
  );
}
