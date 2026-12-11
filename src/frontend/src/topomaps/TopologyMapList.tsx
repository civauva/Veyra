import type { TopologyMapDocument } from "../api/types";
import { TopologyIcon } from "../topology/TopologyParts";
import type { MapSelection } from "./TopologyMapCanvas";
import type { MapStates } from "./TopologyMapSide";
import {
  blockKindWords,
  figuresLine,
  iconOfKind,
  lineLook,
  linePill,
  lookOf,
  lookWords,
  stateNote,
} from "./topologyMapWords";

/** Props for {@link TopologyMapList}. */
export interface TopologyMapListProps {
  /** The map. */
  map: TopologyMapDocument;
  /** How its blocks and lines stand. */
  states: MapStates;
  /** What is selected, or null. */
  selection: MapSelection | null;
  /** Selects a block or a line. */
  onSelect: (selection: MapSelection) => void;
}

/**
 * A topology map on a phone, where cards in boxes would be too small to read: one list grouped by zone, each block a
 * row with its state and figures, and the lines from it under it. A row selects the block, as a card does.
 *
 * @param props - The map, how it stands, and the selection.
 * @returns The list.
 */
export function TopologyMapList({ map, states, selection, onSelect }: TopologyMapListProps) {
  const groups = [...map.zones.map((zone) => ({ id: zone.id, name: zone.name })), { id: "", name: "Not in a zone" }]
    .map((group) => ({ ...group, blocks: map.blocks.filter((block) => (block.zone ?? "") === group.id) }))
    .filter((group) => group.blocks.length > 0);
  const byId = new Map(map.blocks.map((block) => [block.id, block]));

  return (
    <div className="tm-list" data-assistant-part="map">
      {groups.map((group) => (
        <section key={group.id || "none"} className="tm-list-zone" aria-label={group.name}>
          <h2 className="tm-list-zone-name">{group.name}</h2>
          <ul>
            {group.blocks.map((block) => {
              const state = states.blocks.get(block.id);
              const look = lookOf(block, state);
              const hidden = look === "hidden";
              const figures = hidden ? null : figuresLine(state);
              const note = stateNote(look, state);
              const lines = map.lines.filter((line) => line.from === block.id);

              return (
                <li key={block.id}>
                  <button
                    type="button"
                    className={`tm-list-row ${look}`}
                    aria-pressed={selection?.kind === "block" && selection.id === block.id}
                    onClick={() => onSelect({ kind: "block", id: block.id })}
                  >
                    <TopologyIcon name={iconOfKind(block.kind)} size={14} />
                    <span className="tm-list-main">
                      <b>{hidden ? "A block you cannot see" : block.name}</b>
                      <span className="tm-faint">
                        {state?.label ?? blockKindWords[block.kind]} · {block.link ? "linked" : "drawn only"}
                      </span>
                      {figures && <span className="tm-faint">{figures}</span>}
                      {note && <span className="tm-faint">{note}</span>}
                    </span>
                    <span className={`tm-chip ${look}`}>{lookWords[look]}</span>
                  </button>
                  {lines.length > 0 && (
                    <ul className="tm-list-lines">
                      {lines.map((line) => {
                        const to = byId.get(line.to);
                        const lineState = states.lines.get(line.id);
                        const text = linePill(lineLook(lineState, Boolean(block.link && to?.link)), lineState);

                        return (
                          <li key={line.id}>
                            <button
                              type="button"
                              className="tm-link-button"
                              onClick={() => onSelect({ kind: "line", id: line.id })}
                            >
                              {line.kind} {to?.name} · {text}
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}
