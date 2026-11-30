import { useCallback, type KeyboardEvent } from "react";
import { useSearchParams } from "react-router";

import { TopologyIcon } from "./TopologyParts";
import "./topology.css";

/** What a home shows: its own board, the topology map, or the data flow into Veyra (VEY-125 part 3). */
export type HomeTab = "board" | "topology" | "flow";

/** The tabs a home may show in the address; the board is the address without one. */
const addressed: HomeTab[] = ["topology", "flow"];

/**
 * The home's tab, kept in the address as `tab=topology` or `tab=flow` so a link opens the map or the flow and the
 * browser's Back returns to the board. Changing it keeps the rest of the address, the time range included.
 *
 * @returns The tab, and a function that changes it.
 */
export function useHomeTab(): [HomeTab, (tab: HomeTab) => void] {
  const [params, setParams] = useSearchParams();
  const tab: HomeTab = addressed.find((one) => one === params.get("tab")) ?? "board";
  const choose = useCallback(
    (next: HomeTab) =>
      setParams((now) => {
        const changed = new URLSearchParams(now);

        if (next !== "board") {
          changed.set("tab", next);
        } else {
          changed.delete("tab");
        }

        return changed;
      }),
    [setParams],
  );

  return [tab, choose];
}

/** Props for {@link HomeTabs}. */
export interface HomeTabsProps {
  /** The name of the home's own board, such as "Board" or "Forecast". */
  board: string;
  /** The tab shown. */
  tab: HomeTab;
  /** Shows another tab. */
  onChange: (tab: HomeTab) => void;
}

/**
 * The tabs of a home in the Advanced view: its board, the topology map (VEY-125), and the data flow into Veyra (part 3),
 * with the mark that the map and the flow are Advanced only. The arrow keys move between them, as tabs do.
 *
 * @param props - The board's name, the tab shown, and how to change it.
 * @returns The tabs.
 */
export function HomeTabs({ board, tab, onChange }: HomeTabsProps) {
  const tabs: { value: HomeTab; label: string }[] = [
    { value: "board", label: board },
    { value: "topology", label: "Topology" },
    { value: "flow", label: "Data flow" },
  ];
  const onKey = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") {
      return;
    }

    event.preventDefault();
    const at = Math.max(
      0,
      tabs.findIndex((one) => one.value === tab),
    );
    const step = event.key === "ArrowRight" ? 1 : tabs.length - 1;
    const next = tabs[(at + step) % tabs.length]?.value ?? "board";
    onChange(next);
    event.currentTarget.querySelector<HTMLButtonElement>(`[data-tab="${next}"]`)?.focus();
  };

  return (
    <div className="topo-tabs">
      <div role="tablist" aria-label="What the home shows" onKeyDown={onKey}>
        {tabs.map((one) => (
          <button
            key={one.value}
            type="button"
            role="tab"
            data-tab={one.value}
            aria-selected={tab === one.value}
            tabIndex={tab === one.value ? 0 : -1}
            onClick={() => onChange(one.value)}
          >
            {one.label}
          </button>
        ))}
      </div>
      <span className="topo-advanced">Advanced</span>
    </div>
  );
}

/**
 * The mark in a home's header while the topology is being edited (VEY-125 part 2), as the approved mockup draws it:
 * the "Editing" chip and who may edit and what Save does.
 *
 * @returns The chip and its line.
 */
export function EditingNote() {
  return (
    <p className="topo-editing" role="status">
      <span className="topo-editing-chip">
        <TopologyIcon name="edit" size={12} />
        Editing
      </span>
      <span className="topo-editing-note">Editors and Admins can edit · Save applies it for everyone</span>
    </p>
  );
}
