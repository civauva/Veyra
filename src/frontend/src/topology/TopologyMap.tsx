import { useEffect, useId, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";

import { api, ApiError } from "../api/client";
import type { Topology, TopologyCatalog, TopologyHiddenNode } from "../api/types";
import { useShell } from "../app/shellContext";
import { badgesOf, nodeOfAlert, type Badge } from "../city/iso";
import { useIsAdmin } from "../session/useIsAdmin";
import { HelpTip } from "../ui/HelpTip";
import { SideSplitter, useSideWidth } from "../ui/SideSplitter";
import { useZoom } from "../ui/useZoom";
import { ZoomCanvas, ZoomTools } from "../ui/ZoomCanvas";
import { setNode, setNodes } from "./topologyCatalog";
import { edgeLabel, edgeSentence, nodeFigures } from "./topologyFormat";
import { groupIdOf, groupOf, layoutMap, type GroupBy, type MapLayout, type PlacedFrame } from "./topologyLayout";
import {
  EdgeLine,
  EdgePill,
  edgeTone,
  FrameBox,
  Markers,
  markerIds,
  NodeCard,
  TopologyIcon,
  type CardBadge,
} from "./TopologyParts";
import { TopologyChanges } from "./TopologyChanges";
import { TopologyGroupSide } from "./TopologyGroupSide";
import { TopologySide } from "./TopologySide";
import { FlowDetails } from "./TopologyDetails";
import { useGroupBy } from "./useGroupBy";
import { useTopology } from "./useTopology";
import "./topology.css";

/** The groupings the map offers: the systems people made, the hosts, and the environments. */
const groupings: { value: GroupBy; label: string }[] = [
  { value: "system", label: "system" },
  { value: "host", label: "host" },
  { value: "environment", label: "environment" },
];

/** Props for {@link TopologyMap}. */
export interface TopologyMapProps {
  /**
   * What the side panel offers for the selected block or group, such as the dependency map page's Add to topology
   * (ADR 0078). Left out on the Overview.
   */
  pickAction?: (pick: TopologyPick) => ReactNode;
}

/** A block or a group selected on the map, as {@link TopologyMapProps.pickAction} is given it. */
export interface TopologyPick {
  /** The selected blocks' IDs: the block alone, or a group's blocks. */
  ids: string[];
  /** The block's or the group's name. */
  name: string;
  /** The map as drawn, for its lines and names. */
  map: Topology;
}

/** The side panel's width: 300 px at first, from 280 px to 760 px; the page's grid also keeps it under 60%. */
const sideLimits = { initial: 300, min: 280, max: 760 };

/**
 * The dependency map (ADR 0043, ADR 0078): every block of the time range and environment, who calls whom, what runs on
 * which host, and which agent reads which database, laid out from the server's columns: entry, services, and data and
 * outside. Failing calls are red and degraded ones amber. Selecting a block opens it in the side panel and, with the
 * blast radius on, reads the map again around it: the callers that would break if it fails are tinted amber, and what
 * it calls is marked as a possible cause. Find highlights blocks and hides none.
 *
 * The map is observed only (ADR 0078): it is laid out from telemetry, grouped by the systems set on Settings, and
 * nobody draws on it. What people draw, the blocks telemetry cannot see included, lives on the topology maps, which
 * grow from this one. An Admin may still hide a block, and show a hidden one again.
 *
 * @param props - What the side panel offers for a pick.
 * @returns The map with its controls, its legend, the hidden blocks, and the side panel.
 */
export function TopologyMap({ pickAction }: TopologyMapProps) {
  // The open alerts number the blocks, and the first one's way is drawn in red, as in the city (ADR 0052).
  const { status } = useShell();
  const alerts = useMemo(() => (status.snapshot?.alerts ?? []).filter((one) => one.n !== null), [status.snapshot]);
  const numbers = useMemo(() => badgesOf(alerts), [alerts]);
  const first = [...alerts].sort((one, other) => (one.n ?? 0) - (other.n ?? 0))[0];
  const { data, error, reload } = useTopology({ path: first && first.kind !== "host" ? nodeOfAlert(first) : null });
  // The panel beside the map, as wide as the person drags it in this browser (VEY-227).
  const [sideWidth, setSideWidth, resetSideWidth] = useSideWidth("veyra.topology.side", sideLimits);
  // Only Admins hide blocks (ADR 0047), whatever the server says the role may do.
  const admin = useIsAdmin();
  // One choice for the map and the city's skyline, kept for the person (ADR 0052).
  const [groupBy, setGroupBy] = useGroupBy();
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  // The line selected (VEY-214), which opens its details in the side panel instead of a block's.
  const [flow, setFlow] = useState<string | null>(null);
  const [highlight, setHighlight] = useState(true);
  const zoom = useZoom();
  // The blocks the note above the map marks (ADR 0074), and a block being hidden or shown again.
  const [marked, setMarked] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const focused = useTopology({ focus: selected, enabled: highlight && selected !== null });
  const layout = useMemo(() => (data ? layoutMap(data, groupBy) : null), [data, groupBy]);
  const find = useRef<HTMLInputElement>(null);
  const markers = markerIds(useId());

  // "/" finds a block, as the approved map's search box shows, unless the person is typing somewhere.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "/" && !event.ctrlKey && !event.metaKey && !event.altKey && !isTyping(event.target)) {
        event.preventDefault();
        find.current?.focus();
      }
    };

    document.addEventListener("keydown", onKey);

    return () => document.removeEventListener("keydown", onKey);
  }, []);

  if (!data || !layout) {
    return (
      <section className="topo" aria-label="Topology map">
        {error ? (
          <p className="topo-message" role="alert">
            The map could not be read: {error}
          </p>
        ) : (
          <p className="topo-message">Reading the map…</p>
        )}
      </section>
    );
  }

  const node = data.nodes.find((one) => one.id === selected) ?? null;
  const group = node || selected === null ? null : groupOf(data, selected);
  const focus = highlight && focused.data?.focus?.node === selected ? focused.data.focus : null;
  const words = query.trim().toLowerCase();
  const found = new Set(
    words ? data.nodes.filter((one) => one.name.toLowerCase().includes(words)).map((one) => one.id) : marked,
  );
  const mayHide = data.mayEdit && admin;
  // Hiding a block, or showing a hidden one, is saved for everyone at once: the catalog read as saved, changed, and
  // saved again with its version.
  const saveNow = (changeCatalog: (catalog: TopologyCatalog) => TopologyCatalog) => {
    setSaving(true);
    setSaveError(null);
    void api
      .topologyCatalog()
      .then((catalog) => api.saveTopologyCatalog(changeCatalog(catalog)))
      .then(
        () => reload(),
        (failure: unknown) =>
          setSaveError(failure instanceof ApiError || failure instanceof Error ? failure.message : String(failure)),
      )
      .finally(() => setSaving(false));
  };
  const freshIds = [...layout.arrangement.fresh];
  const quietIds = layout.nodes.filter((one) => one.node.quiet).map((one) => one.node.id);
  const onNode = (id: string) => {
    setSelected(id);
    setFlow(null);
  };
  // A frame's group (VEY-211): selected, with its blocks, which may stand in several columns.
  const onFrame = (frame: PlacedFrame) => {
    const id = groupIdOf(frame);

    if (id !== null) {
      setSelected(id);
      setFlow(null);
    }
  };

  return (
    <section className="topo" aria-label="Topology map">
      <div className="topo-tools">
        <p className="topo-count">
          {layout.nodes.filter((one) => !one.node.quiet).length} blocks ·{" "}
          {data.edges.filter((edge) => edge.kind === "calls").length} calls
          <HelpTip label="the dependency map">
            Every block seen in the time range and who depends on whom: calls from traces, what runs on which host from
            metrics, and which agent reads which database. It is laid out from telemetry and nobody draws on it; what
            telemetry cannot see goes on a topology map. Red paths are failing (5% errors or more), amber ones degraded
            (1% or more). Select a block to see what would break if it fails.
          </HelpTip>
        </p>
        <span className="topo-observed small">
          <TopologyIcon name="open" />
          Laid out from telemetry
        </span>
        <div className="topo-group" role="group" aria-label="Group by">
          <span>Group by</span>
          <div className="topo-seg">
            {groupings.map((one) => (
              <button
                key={one.value}
                type="button"
                aria-pressed={groupBy === one.value}
                onClick={() => setGroupBy(one.value)}
              >
                {one.label}
              </button>
            ))}
          </div>
        </div>
        <label className="topo-find">
          <TopologyIcon name="search" />
          <span className="visually-hidden">Find a block</span>
          <input
            ref={find}
            type="search"
            placeholder="Find a block…"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
          {words ? (
            <span className="topo-found" aria-live="polite">
              {found.size} found
            </span>
          ) : (
            <kbd aria-hidden="true">/</kbd>
          )}
        </label>
      </div>

      {saveError && (
        <p className="topo-message" role="alert">
          {saveError}
        </p>
      )}

      <div className="topo-body" style={{ "--topo-side-width": `${sideWidth}px` } as CSSProperties}>
        <div className="topo-canvas">
          <TopologyChanges
            layout="open"
            fresh={freshIds}
            quiet={quietIds}
            leftOut={[]}
            mayAdd={false}
            saving={saving}
            shown={marked}
            onShow={setMarked}
            onAdd={() => undefined}
          />
          {data.nodes.length === 0 ? (
            <p className="topo-message">
              No blocks in this range. Services show once they send traces, hosts once they send metrics.
            </p>
          ) : (
            <div
              className="topo-stage"
              onKeyDown={(event) => {
                if (event.key === "Escape" && (selected || flow)) {
                  setSelected(null);
                  setFlow(null);
                }
              }}
            >
              {/* Fitted when it opens, zoomed and moved by the person (VEY-138). */}
              <ZoomCanvas label="Dependency map" size={{ width: layout.width, height: layout.height }} zoom={zoom} fill>
                {(zoom) => (
                  <MapDrawing
                    map={data}
                    layout={layout}
                    zoom={zoom}
                    markers={markers}
                    selected={selected}
                    found={found}
                    blast={new Set(focus?.blastRadius ?? [])}
                    causes={new Set(focus?.suspects ?? [])}
                    onSelect={onNode}
                    flow={flow}
                    onFlow={(id) => {
                      setSelected(null);
                      setFlow((current) => (current === id ? null : id));
                    }}
                    onFrame={onFrame}
                    members={new Set(group ? (focus?.members ?? group.nodeIds) : [])}
                    numbers={numbers}
                    path={data.path ?? []}
                  />
                )}
              </ZoomCanvas>
            </div>
          )}

          <div className="topo-foot">
            {(node ?? group) && focus ? (
              <p className="topo-banner" role="status">
                <TopologyIcon name="incident" />
                <span>
                  Blast radius of {(node ?? group)?.name}: {focus.blastRadius.length}{" "}
                  {focus.blastRadius.length === 1 ? "caller" : "callers"} · {focus.suspects.length} possible{" "}
                  {focus.suspects.length === 1 ? "cause" : "causes"}
                </span>
                <button type="button" onClick={() => setSelected(null)}>
                  Clear
                </button>
              </p>
            ) : (
              <span />
            )}
            {/* Under the map, where they cover none of it (VEY-138). */}
            <ZoomTools zoom={zoom} />
          </div>

          <Legend map={data} groupBy={groupBy} fresh={layout.arrangement.fresh.size > 0} />
          <HiddenTray
            hidden={data.hidden}
            saving={saving}
            onShow={mayHide ? (id) => saveNow((catalog) => setNode(catalog, id, { hidden: false })) : null}
          />
        </div>

        <SideSplitter
          label="Resize the side panel"
          className="topo-splitter"
          width={sideWidth}
          min={sideLimits.min}
          max={sideLimits.max}
          onWidth={setSideWidth}
          onReset={resetSideWidth}
        />

        {flow && data.edges.some((one) => one.id === flow) ? (
          <aside className="topo-side topo-side-flow" aria-label="Selected flow">
            <FlowDetails edge={flow} onClose={() => setFlow(null)} />
          </aside>
        ) : group ? (
          <TopologyGroupSide
            map={data}
            group={group}
            focus={focus}
            highlight={highlight}
            onHighlight={setHighlight}
            onSelect={setSelected}
            action={pickAction?.({ ids: focus?.members ?? group.nodeIds, name: group.name, map: data })}
          />
        ) : (
          <TopologySide
            action={node ? pickAction?.({ ids: [node.id], name: node.name, map: data }) : undefined}
            map={data}
            node={node}
            focus={focus}
            highlight={highlight}
            onHighlight={setHighlight}
            onSelect={setSelected}
            hide={
              node && mayHide
                ? {
                    onHide: () => {
                      setSelected(null);
                      saveNow((catalog) => setNodes(catalog, [node.id], { hidden: true }));
                    },
                    saving,
                  }
                : null
            }
          />
        )}
      </div>
    </section>
  );
}

/** Whether a key went to a field the person is typing in. */
function isTyping(target: EventTarget | null): boolean {
  const element = target as HTMLElement | null;

  return Boolean(
    element && (element.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(element.tagName ?? "")),
  );
}

/** Props for {@link MapDrawing}. */
export interface MapDrawingProps {
  /** The map. */
  map: Topology;
  /** Where everything goes. */
  layout: MapLayout;
  /** How large it is drawn. */
  zoom: number;
  /** Its arrowheads. */
  markers: ReturnType<typeof markerIds>;
  /** The selected block's or group's ID, or null. */
  selected: string | null;
  /** The blocks of the selected group, drawn as selected with it (VEY-211). */
  members?: Set<string>;
  /** Selects a frame's group from its heading; without it the headings are only words. */
  onFrame?: (frame: PlacedFrame) => void;
  /** The blocks Find found. */
  found: Set<string>;
  /** The callers that would break if the selected block fails. */
  blast: Set<string>;
  /** What the selected block calls, which may be the cause. */
  causes: Set<string>;
  /** Selects a block. */
  onSelect: (id: string) => void;
  /** The line selected, or null. */
  flow?: string | null;
  /** Selects a line (VEY-214); missing on a preview. */
  onFlow?: (id: string) => void;
  /** Each block's alert number, as Needs you counts them (ADR 0052). */
  numbers?: Map<string, Badge>;
  /** The way of the first alert, as node IDs from an entry block, drawn in red; empty for none. */
  path?: string[];
}

/** The map itself: its column headings, frames, edges with their labels, and cards. */
export function MapDrawing({
  map,
  layout,
  zoom,
  markers,
  selected,
  members = new Set(),
  onFrame,
  found,
  blast,
  causes,
  onSelect,
  flow = null,
  onFlow,
  numbers = new Map(),
  path = [],
}: MapDrawingProps) {
  // The way's steps, one dependency from each block of it to the next.
  const steps = new Set(path.slice(1).map((to, at) => `${path[at] ?? ""}>${to}`));
  const names = new Map(map.nodes.map((node) => [node.id, node.name]));
  const to = map.to;
  const related = (id: string) =>
    map.edges.filter(
      (edge) => (edge.kind === "runs-on" && edge.to === id) || (edge.kind === "reads" && edge.from === id),
    ).length;
  const finding = found.size > 0;
  const sentence = (edge: (typeof layout.edges)[number]["edge"]) =>
    edgeSentence(edge, names.get(edge.from) ?? edge.from, names.get(edge.to) ?? edge.to);
  const badgeOf = (id: string): CardBadge | null =>
    blast.has(id)
      ? { text: "↑ would break", tone: "blast" }
      : causes.has(id)
        ? { text: "possible cause", tone: "cause" }
        : null;

  return (
    <svg
      className="topo-svg"
      viewBox={`0 0 ${layout.width} ${layout.height}`}
      width={layout.width * zoom}
      height={layout.height * zoom}
      role="group"
      aria-label={`Map of ${map.nodes.length} blocks`}
    >
      <Markers ids={markers} />
      {layout.heads.map((head) => (
        <text key={head.key} className="topo-head" x={head.x} y={head.y}>
          {`${head.text.toUpperCase()} · ${head.count}`}
        </text>
      ))}
      {layout.frames.map((frame) => (
        <FrameBox
          key={frame.key}
          frame={frame}
          health={frameHealth(frame, map)}
          onSelect={onFrame}
          selected={groupIdOf(frame) !== null && groupIdOf(frame) === selected}
        />
      ))}
      {layout.edges.map((placed) => (
        <EdgeLine
          onPath={steps.has(`${placed.edge.from}>${placed.edge.to}`)}
          key={placed.edge.id}
          placed={placed}
          markers={markers}
          title={sentence(placed.edge)}
          dim={finding && !found.has(placed.edge.from) && !found.has(placed.edge.to)}
          selected={flow === placed.edge.id}
          onSelect={placed.edge.kind === "runs-on" ? undefined : onFlow}
          keyboard={false}
        />
      ))}
      {layout.edges.map((placed) => {
        const text = edgeLabel(placed.edge);

        return (
          text && (
            <EdgePill
              key={`pill-${placed.edge.id}`}
              x={placed.label.x}
              y={placed.label.y}
              text={text}
              tone={edgeTone(placed.edge)}
              title={sentence(placed.edge)}
              dim={finding && !found.has(placed.edge.from) && !found.has(placed.edge.to)}
              selected={flow === placed.edge.id}
              onSelect={onFlow && placed.edge.kind !== "runs-on" ? () => onFlow(placed.edge.id) : undefined}
            />
          )
        );
      })}
      {layout.nodes.map((placed) => (
        <NodeCard
          key={placed.node.id}
          node={placed.node}
          box={placed}
          figures={nodeFigures(placed.node, related(placed.node.id), to)}
          selected={placed.node.id === selected || members.has(placed.node.id)}
          tint={blast.has(placed.node.id) ? "blast" : causes.has(placed.node.id) ? "cause" : null}
          badge={badgeOf(placed.node.id)}
          number={numbers.get(placed.node.id) ?? null}
          found={found.has(placed.node.id)}
          dim={finding && !found.has(placed.node.id)}
          onSelect={(id) => onSelect(id)}
          isNew={layout.arrangement.fresh.has(placed.node.id)}
        />
      ))}
    </svg>
  );
}

/**
 * A frame's group health in words (ADR 0052): how many of its blocks burn and glow, and a host's own fire or glow;
 * null when all is calm. The frame's key names its group: a system, a host, or an environment.
 */
function frameHealth(frame: PlacedFrame, map: Topology): { words: string; critical: boolean } | null {
  const id = groupIdOf(frame);
  const group = id === null ? undefined : map.groups.find((one) => one.id === id);

  if (!group) {
    return null;
  }

  const words = [
    group.criticals ? `${group.criticals} on fire` : null,
    group.warnings ? `${group.warnings} glowing` : null,
    group.state === "critical" ? "host on fire" : group.state === "warning" ? "host glowing" : null,
  ].filter(Boolean);

  return words.length === 0
    ? null
    : { words: words.join(" · "), critical: (group.criticals ?? 0) > 0 || group.state === "critical" };
}

/** Props for {@link Legend}. */
interface LegendProps {
  /** The map, for the marks it uses. */
  map: Topology;
  /** How it is grouped. */
  groupBy: GroupBy;
  /** Whether a block is drawn as new (ADR 0074). */
  fresh: boolean;
}

/** The legend under the map: health, the kinds of edges, the blast radius's marks, and what is new or quiet. */
function Legend({ map, groupBy, fresh }: LegendProps) {
  const quiet = map.nodes.some((node) => node.quiet);

  return (
    <ul className="topo-legend" aria-label="Legend">
      <li>
        <span className="topo-key-dots" aria-hidden="true">
          <i className="ok" />
          <i className="warning" />
          <i className="critical" />
        </span>
        health
      </li>
      <li>
        <span className="topo-key-line" aria-hidden="true" />
        call (traces)
      </li>
      <li>
        <span className="topo-key-line degraded" aria-hidden="true" />
        degraded
      </li>
      <li>
        <span className="topo-key-line failing" aria-hidden="true" />
        failing
      </li>
      <li>
        <span className="topo-key-line reads" aria-hidden="true" />
        agent reads · check watches
      </li>
      {groupBy === "environment" && (
        <li>
          <span className="topo-key-line runs-on" aria-hidden="true" />
          runs on
        </li>
      )}
      {groupBy === "system" && (
        <li>
          <span className="topo-key-box system" aria-hidden="true" />
          system
        </li>
      )}
      <li>
        <span className="topo-key-box blast" aria-hidden="true" />
        would break
      </li>
      <li>
        <span className="topo-key-box cause" aria-hidden="true" />
        possible cause
      </li>
      {fresh && (
        <li>
          <span className="topo-key-box new" aria-hidden="true" />
          new on the map
        </li>
      )}
      {quiet && (
        <li>
          <span className="topo-key-box quiet" aria-hidden="true" />
          quiet · no calls now
        </li>
      )}
    </ul>
  );
}

/** Props for {@link HiddenTray}. */
interface HiddenTrayProps {
  /** The hidden blocks. */
  hidden: TopologyHiddenNode[];
  /** Whether a change is being saved. */
  saving: boolean;
  /** Brings one back, for Admins; null for everyone else. */
  onShow: ((id: string) => void) | null;
}

/** The blocks someone hid, under the map, each with Show for Admins; nothing when none is hidden. */
function HiddenTray({ hidden, saving, onShow }: HiddenTrayProps) {
  if (hidden.length === 0) {
    return null;
  }

  return (
    <section className="topo-hidden" aria-label="Hidden blocks">
      <h3>
        <TopologyIcon name="hide" />
        Hidden · {hidden.length}
        <HelpTip label="hidden blocks">
          Blocks an Admin hid from the map, with their edges. They still send telemetry and keep their alerts. Show
          brings one back for everyone.
        </HelpTip>
      </h3>
      <ul>
        {hidden.map((one) => (
          <li key={one.id}>
            <span title={one.label}>{one.name}</span>
            {onShow && (
              <button type="button" aria-label={`Show ${one.name}`} disabled={saving} onClick={() => onShow(one.id)}>
                Show
              </button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
