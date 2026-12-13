import { Link, useSearchParams } from "react-router";

import type {
  TopologyMapBlock,
  TopologyMapBlockState,
  TopologyMapDocument,
  TopologyMapLine,
  TopologyMapLineState,
  TopologyMapMatch,
  TopologyMapSuggestion,
  TopologyZone,
} from "../api/types";
import { useMayView } from "../session/useMayView";
import { carryTime } from "../time/carryTime";
import { formatMs, formatRate, formatShare, shareTone } from "../topology/topologyFormat";
import { TopologyIcon } from "../topology/TopologyParts";
import { Figure } from "../topology/TopologySide";
import { HelpTip } from "../ui/HelpTip";
import type { Finding, SeenLine } from "./topologyMapDetect";
import { blockKinds, heightOf, lineKinds, widthOf, zoneKinds } from "./topologyMapModel";
import type { Picked } from "./topologyMapTools";
import {
  blockKindWords,
  iconOfKind,
  lineLook,
  linePill,
  lookOf,
  lookWords,
  stateNote,
  zoneKindWords,
} from "./topologyMapWords";
import "../topology/topology.css";

/** How each block and line stands, by ID, as the side panel reads them. */
export interface MapStates {
  /** Each block's state. */
  blocks: ReadonlyMap<string, TopologyMapBlockState>;
  /** Each line's state. */
  lines: ReadonlyMap<string, TopologyMapLineState>;
}

/** Props for {@link MapSummary}. */
export interface MapSummaryProps {
  /** The map. */
  map: TopologyMapDocument;
  /** How its blocks stand. */
  states: MapStates;
  /** Selects a block on the map. */
  onSelectBlock: (id: string) => void;
}

/**
 * What the side panel shows while nothing is selected: the linked blocks that need someone, critical first, then how
 * many are drawn only and which are quiet, so the map's state reads in one glance.
 *
 * @param props - The map, its states, and how to select a block.
 * @returns The summary.
 */
export function MapSummary({ map, states, onSelectBlock }: MapSummaryProps) {
  const [params] = useSearchParams();
  const looks = map.blocks.map((block) => ({ block, state: states.blocks.get(block.id) }));
  const needs = looks
    .filter(({ block, state }) => ["critical", "warning"].includes(lookOf(block, state)))
    .sort(
      (one, other) =>
        (lookOf(one.block, one.state) === "critical" ? -1 : 0) -
        (lookOf(other.block, other.state) === "critical" ? -1 : 0),
    );
  const drawn = looks.filter(({ block }) => !block.link).length;
  const quiet = looks.filter(({ block, state }) => lookOf(block, state) === "quiet");

  return (
    <section className="tm-side-part" aria-labelledby="tm-needs" data-assistant-part="side">
      <h2 id="tm-needs" className="tm-side-title">
        What needs you
        <HelpTip label="What needs you">
          The linked blocks with open alerts, critical first. A name opens its page; Show selects it on the map.
        </HelpTip>
      </h2>
      {needs.length === 0 ? (
        <p className="tm-calm">Nothing on this map has an open alert.</p>
      ) : (
        <ul className="tm-needs">
          {needs.map(({ block, state }) => {
            const look = lookOf(block, state);

            return (
              <li key={block.id} className={`tm-need ${look}`}>
                <span className="tm-need-word">{lookWords[look]}</span>
                {state?.href ? <Link to={carryTime(state.href, params)}>{block.name}</Link> : <b>{block.name}</b>}
                <span className="tm-faint">
                  {state?.alerts ?? 0} open {(state?.alerts ?? 0) === 1 ? "alert" : "alerts"}
                </span>
                <button type="button" className="tm-link-button" onClick={() => onSelectBlock(block.id)}>
                  Show
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <p className="tm-faint">
        {drawn === 0
          ? "Every block is linked."
          : `${drawn} drawn only: telemetry does not see ${drawn === 1 ? "it" : "them"}.`}
      </p>
      {quiet.length > 0 && (
        <p className="tm-faint">
          Quiet for 7 days: {quiet.map(({ block }) => block.name).join(", ")}. Take them off if they are gone.
        </p>
      )}
    </section>
  );
}

/** Props for {@link BlockPanel}. */
export interface BlockPanelProps {
  /** The map. */
  map: TopologyMapDocument;
  /** The block selected. */
  block: TopologyMapBlock;
  /** How the map's blocks and lines stand. */
  states: MapStates;
  /** Closes the panel. */
  onClose: () => void;
  /** Selects a line of the block. */
  onSelectLine: (id: string) => void;
}

/**
 * A selected block: its name and zone, what it is linked to with the way to its page, its figures, and the lines on
 * this map from and to it.
 *
 * @param props - The block, the map, how they stand, and the actions.
 * @returns The panel's content.
 */
export function BlockPanel({ map, block, states, onClose, onSelectLine }: BlockPanelProps) {
  const [params] = useSearchParams();
  const state = states.blocks.get(block.id);
  const look = lookOf(block, state);
  const hidden = look === "hidden";
  const zone = map.zones.find((one) => one.id === block.zone);
  const names = new Map(map.blocks.map((one) => [one.id, one.name]));
  const own = map.lines.filter((line) => line.from === block.id || line.to === block.id);
  const note = stateNote(look, state);

  return (
    <section className="tm-side-part" aria-labelledby="tm-selected" data-assistant-part="side">
      <div className="tm-side-head">
        <span className="tm-side-title" id="tm-selected">
          Selected block
          <HelpTip label="Selected block">
            A block of this map. A linked one shows its health and figures from telemetry; a drawn-only one is kept by
            hand.
          </HelpTip>
        </span>
        <span className={`tm-chip ${look}`}>{lookWords[look]}</span>
        <button type="button" className="tm-close" aria-label="Close the panel" onClick={onClose}>
          <TopologyIcon name="close" size={12} />
        </button>
      </div>
      <h2 className="tm-side-name">{hidden ? "A block you cannot see" : block.name}</h2>
      <p className="tm-faint">
        {blockKindWords[block.kind]}
        {zone ? ` · in ${zone.name}${zone.kind === "plain" ? "" : ` · ${zoneKindWords[zone.kind]}`}` : ""}
      </p>
      {block.link ? (
        <div className="tm-linked">
          <TopologyIcon name={iconOfKind(block.kind)} size={14} />
          <div>
            <b>
              Linked to the {(state?.label ?? blockKindWords[block.kind]).toLowerCase()}{" "}
              {hidden ? "you cannot see" : block.link.split(":").slice(2).join(":") || block.link}
            </b>
            <span className="tm-faint">Its health, alerts, and figures show here.</span>
          </div>
          {state?.href && !hidden && (
            <Link className="tm-open" to={carryTime(state.href, params)} aria-label={`Open ${block.name}`}>
              Open →
            </Link>
          )}
        </div>
      ) : (
        <p className="tm-drawn-note">
          Drawn only: it stands for something telemetry does not see, such as a firewall or a vendor.
        </p>
      )}
      {note && <p className="tm-faint">{note}</p>}
      {block.link && !hidden && (
        <dl className="topo-figures">
          <Figure name="Requests" help="Requests or calls a second over the range.">
            {formatRate(state?.callsPerSecond ?? null)}
          </Figure>
          <Figure name="Errors" help="The share of them that failed." tone={shareTone(state?.errorRatio ?? null)}>
            {formatShare(state?.errorRatio ?? null)}
          </Figure>
          <Figure name="p95" help="95 of every 100 took this long or less.">
            {formatMs(state?.p95Ms ?? null)}
          </Figure>
          <Figure
            name="Alerts"
            help="Its open alerts."
            tone={look === "critical" ? "bad" : look === "warning" ? "warn" : "ok"}
          >
            {state?.alerts ?? 0}
          </Figure>
        </dl>
      )}
      {block.note && <p className="tm-note advanced-only">{block.note}</p>}
      <div className="advanced-only" data-assistant-part="lines">
        <h3 className="tm-side-title">
          On this map
          <HelpTip label="On this map">The lines drawn from and to this block, with what was seen on them.</HelpTip>
        </h3>
        {own.length === 0 ? (
          <p className="tm-faint">No line is drawn to or from it.</p>
        ) : (
          <ul className="tm-rows">
            {own.map((line) => {
              const outgoing = line.from === block.id;
              const other = map.blocks.find((one) => one.id === (outgoing ? line.to : line.from));
              const linked = Boolean(block.link && other?.link);
              const lineState = states.lines.get(line.id);
              const lineText = linePill(lineLook(lineState, linked), lineState);

              return (
                <li key={line.id}>
                  <button type="button" className="tm-row" onClick={() => onSelectLine(line.id)}>
                    <span>
                      {outgoing ? capital(line.kind) : `${capital(line.kind)} by`}{" "}
                      <b>{names.get(outgoing ? line.to : line.from)}</b>
                    </span>
                    <span className="tm-faint">{lineText}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}

/** Props for {@link LinePanel}. */
export interface LinePanelProps {
  /** The map. */
  map: TopologyMapDocument;
  /** The line selected. */
  line: TopologyMapLine;
  /** How the map's lines stand. */
  states: MapStates;
  /** Closes the panel. */
  onClose: () => void;
}

/**
 * A selected line: its two blocks, what was seen on it, and the way to its calls on the dependency map.
 *
 * @param props - The line, the map, how it stands, and the way to close it.
 * @returns The panel's content.
 */
export function LinePanel({ map, line, states, onClose }: LinePanelProps) {
  // The calls open on the dependency map, an area of its own (ADR 0079): only for those it opens to.
  const mayDependencies = useMayView("topology");
  const [params] = useSearchParams();
  const from = map.blocks.find((one) => one.id === line.from);
  const to = map.blocks.find((one) => one.id === line.to);
  const state = states.lines.get(line.id);
  const look = lineLook(state, Boolean(from?.link && to?.link));

  return (
    <section className="tm-side-part" aria-labelledby="tm-selected-line" data-assistant-part="side">
      <div className="tm-side-head">
        <span className="tm-side-title" id="tm-selected-line">
          Selected line
          <HelpTip label="Selected line">
            A line of this map. Between two linked blocks it shows the calls seen; otherwise it is drawn only.
          </HelpTip>
        </span>
        <button type="button" className="tm-close" aria-label="Close the panel" onClick={onClose}>
          <TopologyIcon name="close" size={12} />
        </button>
      </div>
      <h2 className="tm-side-name">
        {from?.name} → {to?.name}
      </h2>
      <p className="tm-faint">
        {capital(line.kind)} · {linePill(look, state)}
      </p>
      {look === "drawn" && <p className="tm-drawn-note">Drawn only: one of its blocks is not linked.</p>}
      {look === "none" && <p className="tm-drawn-note">No calls were seen between these blocks in the range.</p>}
      {state?.seen && (
        <dl className="topo-figures">
          <Figure name="Calls" help="Calls a second seen between the two blocks.">
            {formatRate(state.callsPerSecond)}
          </Figure>
          <Figure name="Errors" help="The share of them that failed." tone={shareTone(state.errorRatio)}>
            {formatShare(state.errorRatio)}
          </Figure>
          <Figure name="p95" help="95 of every 100 calls took this long or less.">
            {formatMs(state.p95Ms)}
          </Figure>
        </dl>
      )}
      {state?.edge && mayDependencies && (
        <Link className="tm-open" to={carryTime(`/dependencies?flow=${encodeURIComponent(state.edge)}`, params)}>
          Open its calls →
        </Link>
      )}
      {line.note && <p className="tm-note advanced-only">{line.note}</p>}
    </section>
  );
}

/** Props for {@link DetectPanel}. */
export interface DetectPanelProps {
  /** The map or its draft, for its blocks' names. */
  map: TopologyMapDocument;
  /** Dependencies seen between two blocks the map has, that it does not draw. */
  seen: SeenLine[];
  /** Dependencies seen whose other end is not on the map. */
  missing: TopologyMapSuggestion[];
  /** Drawn-only blocks named like a block seen, to link. */
  matches: TopologyMapMatch[];
  /** What looks wrong on the map. */
  findings: Finding[];
  /** Whether the person may change the map; others only read the lists. */
  mayEdit: boolean;
  /** Whether a save is going on, so nothing is sent twice. */
  busy: boolean;
  /** Draws one on the map. */
  onAdd: (suggestion: TopologyMapSuggestion) => void;
  /** Draws all of a list as one change. */
  onAddAll: (suggestions: TopologyMapSuggestion[]) => void;
  /** Dismisses one for this map. */
  onDismiss: (suggestion: TopologyMapSuggestion) => void;
  /** Links blocks to what they were matched to, as one change. */
  onLink: (matches: TopologyMapMatch[]) => void;
  /** Selects what a finding is about. */
  onShow: (picked: Picked) => void;
  /** Closes the panel. */
  onClose: () => void;
}

/** One dependency seen, with Add and Dismiss. */
function SuggestionRow({
  suggestion,
  mayEdit,
  busy,
  onAdd,
  onDismiss,
}: Pick<DetectPanelProps, "mayEdit" | "busy" | "onAdd" | "onDismiss"> & { suggestion: TopologyMapSuggestion }) {
  return (
    <li className="tm-suggestion">
      <span>
        <b>{suggestion.fromName}</b> → <b>{suggestion.toName}</b>
        {(suggestion.toBlock === null || suggestion.fromBlock === null) && (
          <span className="tm-new-word">not on the map</span>
        )}
      </span>
      <span className="tm-faint">
        {suggestion.kind} · {formatRate(suggestion.callsPerSecond)}
      </span>
      {mayEdit && (
        <span className="tm-suggestion-actions">
          <button
            type="button"
            className="tm-button primary"
            disabled={busy}
            aria-label={`Add ${suggestion.fromName} to ${suggestion.toName}`}
            onClick={() => onAdd(suggestion)}
          >
            Add
          </button>
          <button
            type="button"
            className="tm-button"
            disabled={busy}
            aria-label={`Dismiss ${suggestion.fromName} to ${suggestion.toName}`}
            onClick={() => onDismiss(suggestion)}
          >
            Dismiss
          </button>
        </span>
      )}
    </li>
  );
}

/**
 * What the map can learn from telemetry (ADR 0078, ADR 0080): the dependencies seen between its blocks that it does not
 * draw, those whose other end is not on it, the blocks drawn only that are named like a block seen, and a check of
 * what looks wrong. Each is added, linked, or shown with a click, one at a time or all at once; nothing changes by
 * itself.
 *
 * @param props - The lists and what each button does.
 * @returns The panel.
 */
export function DetectPanel({
  map,
  seen,
  missing,
  matches,
  findings,
  mayEdit,
  busy,
  onAdd,
  onAddAll,
  onDismiss,
  onLink,
  onShow,
  onClose,
}: DetectPanelProps) {
  const names = new Map(map.blocks.map((one) => [one.id, one.name]));
  const row = (suggestion: TopologyMapSuggestion) => (
    <SuggestionRow
      key={suggestion.edge}
      suggestion={suggestion}
      mayEdit={mayEdit}
      busy={busy}
      onAdd={onAdd}
      onDismiss={onDismiss}
    />
  );
  const all = (list: TopologyMapSuggestion[], words: string) =>
    mayEdit &&
    list.length > 1 && (
      <button type="button" className="tm-link-button" disabled={busy} onClick={() => onAddAll(list)}>
        {words}
      </button>
    );

  return (
    <section className="tm-side-part tm-detect" aria-label="Detect" data-assistant-part="side">
      <div className="tm-side-head">
        <h2 className="tm-side-title">
          Detect
          <HelpTip label="Detect">
            What telemetry saw that the map does not draw, blocks named like ones seen, and what looks wrong. Nothing
            changes until you click; in edit mode it joins the draft, so Undo takes it back.
          </HelpTip>
        </h2>
        <button type="button" className="tm-close" aria-label="Close the list" onClick={onClose}>
          <TopologyIcon name="close" size={12} />
        </button>
      </div>

      {seen.length > 0 && (
        <div className="tm-detect-part">
          <div className="tm-detect-head">
            <span className="tm-side-title">Seen between blocks on the map</span>
            {all(
              seen.map((one) => one.suggestion),
              `Draw all ${seen.length}`,
            )}
          </div>
          <ul className="tm-suggestions">{seen.map((one) => row(one.suggestion))}</ul>
        </div>
      )}

      <div className="tm-detect-part">
        <div className="tm-detect-head">
          <span className="tm-side-title" id="tm-review">
            Seen, not on this map
            <HelpTip label="Seen, not on this map">
              Dependencies telemetry saw from or to a linked block whose other end this map does not have. Add draws the
              line and the block; Dismiss stops suggesting it for this map.
            </HelpTip>
          </span>
          {all(missing, `Add all ${missing.length}`)}
        </div>
        {missing.length === 0 && seen.length === 0 ? (
          <p className="tm-calm">The map draws every dependency seen.</p>
        ) : missing.length === 0 ? (
          <p className="tm-faint">Every block they reach is on the map.</p>
        ) : (
          <ul className="tm-suggestions">{missing.map(row)}</ul>
        )}
      </div>

      {matches.length > 0 && (
        <div className="tm-detect-part">
          <div className="tm-detect-head">
            <span className="tm-side-title">
              Blocks to link
              <HelpTip label="Blocks to link">
                Blocks drawn only whose names match a block telemetry sees. Linking them shows their health and calls.
              </HelpTip>
            </span>
            {mayEdit && matches.length > 1 && (
              <button type="button" className="tm-link-button" disabled={busy} onClick={() => onLink(matches)}>
                Link all {matches.length}
              </button>
            )}
          </div>
          <ul className="tm-suggestions">
            {matches.map((match) => (
              <li key={match.block} className="tm-suggestion">
                <span>
                  <b>{names.get(match.block)}</b> looks like <b>{match.name}</b>
                </span>
                <span className="tm-faint">{match.link}</span>
                {mayEdit && (
                  <span className="tm-suggestion-actions">
                    <button
                      type="button"
                      className="tm-button primary"
                      disabled={busy}
                      aria-label={`Link ${names.get(match.block)} to ${match.name}`}
                      onClick={() => onLink([match])}
                    >
                      Link
                    </button>
                  </span>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      {!mayEdit && <p className="tm-faint">Adding them needs Edit on the Topology maps area.</p>}

      <div className="tm-detect-part">
        <span className="tm-side-title">
          Check the map
          <HelpTip label="Check the map">
            Cards on one another, blocks outside their zone, linked blocks that saw nothing, and lines with no calls in
            the range. Show them selects them on the map.
          </HelpTip>
        </span>
        {findings.length === 0 ? (
          <p className="tm-calm">Nothing looks wrong.</p>
        ) : (
          <ul className="tm-suggestions">
            {findings.map((finding) => (
              <li key={finding.kind} className="tm-suggestion">
                <span>{finding.text}</span>
                <span className="tm-suggestion-actions">
                  <button type="button" className="tm-button" onClick={() => onShow(finding.picked)}>
                    Show them
                  </button>
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

/** Props for {@link BlockFields}. */
export interface BlockFieldsProps {
  /** The map, for its zones. */
  map: TopologyMapDocument;
  /** The block being edited. */
  block: TopologyMapBlock;
  /** Changes its fields as one step. */
  onChange: (change: Partial<Omit<TopologyMapBlock, "id" | "x" | "y">>) => void;
  /** Takes it off the map. */
  onDelete: () => void;
}

/**
 * The fields of a block in edit mode: its name, kind, zone, criticality, link, and note.
 *
 * @param props - The block and how to change it.
 * @returns The fields.
 */
export function BlockFields({ map, block, onChange, onDelete }: BlockFieldsProps) {
  return (
    <section className="tm-side-part tm-fields" aria-label="Edit the block" data-assistant-part="side">
      <h2 className="tm-side-title">
        Edit the block
        <HelpTip label="Edit the block">
          Its name and kind on this map, the zone it sits in, and the dependency map block it stands for. Leave the link
          empty for a block telemetry does not see.
        </HelpTip>
      </h2>
      <label>
        Name
        <input value={block.name} maxLength={200} onChange={(event) => onChange({ name: event.target.value })} />
      </label>
      <label>
        Kind
        <select
          value={block.kind}
          onChange={(event) => onChange({ kind: event.target.value as TopologyMapBlock["kind"] })}
        >
          {blockKinds.map((kind) => (
            <option key={kind} value={kind}>
              {blockKindWords[kind]}
            </option>
          ))}
        </select>
      </label>
      <label>
        Zone
        <select value={block.zone ?? ""} onChange={(event) => onChange({ zone: event.target.value || null })}>
          <option value="">No zone</option>
          {map.zones.map((zone: TopologyZone) => (
            <option key={zone.id} value={zone.id}>
              {zone.name}
            </option>
          ))}
        </select>
      </label>
      <label>
        Criticality
        <select
          value={block.criticality ?? ""}
          onChange={(event) =>
            onChange({ criticality: (event.target.value || null) as TopologyMapBlock["criticality"] })
          }
        >
          <option value="">Not set</option>
          <option value="critical">Critical</option>
          <option value="normal">Normal</option>
          <option value="low">Low</option>
        </select>
      </label>
      <label>
        Linked to
        <input
          value={block.link ?? ""}
          placeholder="service:production:orders-api"
          onChange={(event) => onChange({ link: event.target.value.trim() || null })}
        />
      </label>
      <label>
        Note
        <textarea
          value={block.note ?? ""}
          maxLength={1000}
          rows={3}
          onChange={(event) => onChange({ note: event.target.value || null })}
        />
      </label>
      <label className="tm-check">
        <input
          type="checkbox"
          checked={block.pinned ?? false}
          onChange={(event) => onChange({ pinned: event.target.checked })}
        />
        Keep in place when arranging
      </label>
      {(block.width || block.height) && (
        <p className="tm-faint tm-size-line">
          {Math.round(widthOf(block))} × {Math.round(heightOf(block))}{" "}
          <button type="button" className="tm-link-button" onClick={() => onChange({ width: null, height: null })}>
            Standard size
          </button>
        </p>
      )}
      <button type="button" className="tm-button danger" onClick={onDelete}>
        Delete block
      </button>
    </section>
  );
}

/** Props for {@link ZoneFields}. */
export interface ZoneFieldsProps {
  /** The zone being edited. */
  zone: TopologyZone;
  /** Changes its name or kind. */
  onChange: (change: Partial<Pick<TopologyZone, "name" | "kind">>) => void;
  /** Takes it off the map; what it holds stays. */
  onDelete: () => void;
}

/**
 * The fields of a zone in edit mode: its name and kind.
 *
 * @param props - The zone and how to change it.
 * @returns The fields.
 */
export function ZoneFields({ zone, onChange, onDelete }: ZoneFieldsProps) {
  return (
    <section className="tm-side-part tm-fields" aria-label="Edit the zone" data-assistant-part="side">
      <h2 className="tm-side-title">
        Edit the zone
        <HelpTip label="Edit the zone">
          A zone is a named box: an environment, a network zone, a system, or plain. Drag its name to move it with what
          it holds, and its corner to resize it.
        </HelpTip>
      </h2>
      <label>
        Name
        <input value={zone.name} maxLength={200} onChange={(event) => onChange({ name: event.target.value })} />
      </label>
      <label>
        Kind
        <select value={zone.kind} onChange={(event) => onChange({ kind: event.target.value as TopologyZone["kind"] })}>
          {zoneKinds.map((kind) => (
            <option key={kind} value={kind}>
              {zoneKindWords[kind]}
            </option>
          ))}
        </select>
      </label>
      <button type="button" className="tm-button danger" onClick={onDelete}>
        Delete zone
      </button>
    </section>
  );
}

/** Props for {@link LineFields}. */
export interface LineFieldsProps {
  /** The line being edited. */
  line: TopologyMapLine;
  /** Changes its kind, criticality, or note. */
  onChange: (change: Partial<Pick<TopologyMapLine, "kind" | "criticality" | "note">>) => void;
  /** Takes it off the map. */
  onDelete: () => void;
}

/**
 * The fields of a line in edit mode: its kind, criticality, and note.
 *
 * @param props - The line and how to change it.
 * @returns The fields.
 */
export function LineFields({ line, onChange, onDelete }: LineFieldsProps) {
  return (
    <section className="tm-side-part tm-fields" aria-label="Edit the line" data-assistant-part="side">
      <h2 className="tm-side-title">
        Edit the line
        <HelpTip label="Edit the line">What the line stands for, how much it matters, and why it is there.</HelpTip>
      </h2>
      <label>
        Kind
        <select
          value={line.kind}
          onChange={(event) => onChange({ kind: event.target.value as TopologyMapLine["kind"] })}
        >
          {lineKinds.map((kind) => (
            <option key={kind} value={kind}>
              {kind}
            </option>
          ))}
        </select>
      </label>
      <label>
        Criticality
        <select
          value={line.criticality ?? ""}
          onChange={(event) =>
            onChange({ criticality: (event.target.value || null) as TopologyMapLine["criticality"] })
          }
        >
          <option value="">Not set</option>
          <option value="critical">Critical</option>
          <option value="normal">Normal</option>
          <option value="low">Low</option>
        </select>
      </label>
      <label>
        Note
        <textarea
          value={line.note ?? ""}
          maxLength={1000}
          rows={3}
          onChange={(event) => onChange({ note: event.target.value || null })}
        />
      </label>
      <button type="button" className="tm-button danger" onClick={onDelete}>
        Delete line
      </button>
    </section>
  );
}

/** A word with its first letter in capitals. */
function capital(word: string): string {
  return word.charAt(0).toUpperCase() + word.slice(1);
}
