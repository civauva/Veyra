import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";

import type { TopologyLayout } from "../api/types";
import { TopologyIcon, type TopologyIconName } from "./TopologyParts";
import { layoutName, layouts } from "./topologyLayoutMode";

/** The picture of each layout. */
const iconOf: Record<TopologyLayout, TopologyIconName> = { fixed: "fixed", "fixed-new": "fixedNew", open: "open" };

/** Props for {@link TopologyLayoutMenu}. */
export interface TopologyLayoutMenuProps {
  /** How the map is laid out now. */
  layout: TopologyLayout;
  /** Whether the person may change it: an Admin. */
  mayChange: boolean;
  /** Whether a change is being saved. */
  saving: boolean;
  /** Changes the layout for everyone. */
  onChoose: (layout: TopologyLayout) => void;
}

/**
 * The Layout button of the map's toolbar (ADR 0074): it names how the map is laid out, and opens a menu of the three
 * layouts with what each does. Admins choose one for everyone; everyone else reads them, and can still reach each with
 * the keyboard. Opening it puts the focus on the layout in use; the arrows, Home, and End move between layouts, and
 * Escape or a click outside closes the menu, with the focus back on the button.
 *
 * @param props - The layout, whether it may change, and what changes it.
 * @returns The button and its menu.
 */
export function TopologyLayoutMenu({ layout, mayChange, saving, onChoose }: TopologyLayoutMenuProps) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const items = () => [...(menu.current?.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]') ?? [])];
  // Moves the focus between layouts with the arrows, Home, and End.
  const onKey = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const all = items();
    const at = all.indexOf(document.activeElement as HTMLButtonElement);
    const to =
      event.key === "ArrowDown"
        ? (at + 1) % all.length
        : event.key === "ArrowUp"
          ? (at - 1 + all.length) % all.length
          : event.key === "Home"
            ? 0
            : event.key === "End"
              ? all.length - 1
              : null;

    if (to !== null) {
      event.preventDefault();
      all[to]?.focus();
    }
  };

  useEffect(() => {
    if (open) {
      (items().find((item) => item.getAttribute("aria-checked") === "true") ?? items()[0])?.focus();
    }
  }, [open]);

  useEffect(() => {
    if (!open) {
      return undefined;
    }

    const away = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        button.current?.focus();
      }
    };

    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", escape);

    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);

  return (
    <div className="topo-layout" ref={root}>
      <button
        ref={button}
        type="button"
        className={open ? "button topo-layout-button open" : "button topo-layout-button"}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((now) => !now)}
      >
        <TopologyIcon name={iconOf[layout]} />
        <span className="topo-layout-what">Layout</span>
        <b>{saving ? "Saving…" : layoutName(layout)}</b>
        <TopologyIcon name="chevron" size={12} />
      </button>
      {open && (
        <div ref={menu} className="topo-layout-menu" role="menu" aria-label="How the map is laid out" onKeyDown={onKey}>
          <p className="topo-caps">How the map is laid out</p>
          {layouts.map((one) => (
            <button
              key={one.id}
              type="button"
              role="menuitemradio"
              aria-checked={one.id === layout}
              className={one.id === layout ? "topo-layout-row on" : "topo-layout-row"}
              aria-disabled={!mayChange || saving}
              onClick={() => {
                if (!mayChange || saving) {
                  return;
                }

                setOpen(false);
                button.current?.focus();

                if (one.id !== layout) {
                  onChoose(one.id);
                }
              }}
            >
              <span className="topo-layout-icon">
                <TopologyIcon name={iconOf[one.id]} size={16} />
              </span>
              <span>
                <b>{one.name}</b>
                <small>{one.says}</small>
              </span>
              {one.id === layout && <TopologyIcon name="tick" className="topo-layout-tick" />}
            </button>
          ))}
          <p className="topo-layout-foot">
            {mayChange
              ? "For everyone. Choosing Fixed keeps every block where it stands now."
              : "The same for everyone. Only Admins change it."}
          </p>
        </div>
      )}
    </div>
  );
}
