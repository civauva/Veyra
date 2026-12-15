import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { Link, useSearchParams } from "react-router";

import { alertFixPath } from "../../../alerts/rulePath";
import { LevelMark } from "../../../alerts/LevelMark";
import { formatMeasure, ruleSentence, ruleSummary, subjectLabel } from "../../../alerts/ruleWords";
import type {
  AlertSeverity,
  City,
  CityDistrict,
  HomeAlert,
  TopologyMapDocument,
  TopologyMapSummary,
} from "../../../api/types";
import { useShell } from "../../../app/shellContext";
import { CityDrawer } from "../../../city/CityDrawer";
import { CityGroupDrawer } from "../../../city/CityGroupDrawer";
import { mapMoveOf } from "../../../city/cityArrangement";
import { CityMap, rateWords, type CityEdit, type CityTip } from "../../../city/CityMap";
import { cityNodeIds, cityOfMap } from "../../../city/cityOfMap";
import { badgesOf, cityBounds, groundAt, nodeOfAlert, project, type Point } from "../../../city/iso";
import { useCityFigures } from "../../../city/useCityFigures";
import { formatAge } from "../../../home/homeFormat";
import { Figures } from "../../../overview/OverviewTiles";
import "../../../overview/overview.css";
import { useMayEdit } from "../../../session/useMayEdit";
import { useMayView } from "../../../session/useMayView";
import { carryTime } from "../../../time/carryTime";
import { groupOf } from "../../../topology/topologyLayout";
import { moveBlock, moveZone, resizeZone } from "../../../topomaps/topologyMapModel";
import { useDraft } from "../../../topomaps/useDraft";
import { useSaveTopologyMap, useTopologyMaps } from "../../../topomaps/useTopologyMaps";
import { useTopologyMapView } from "../../../topomaps/useTopologyMapView";
import { HelpTip } from "../../../ui/HelpTip";
import { incidentPath } from "../../../incidents/incidentShape";
import { alertTarget } from "../../../overview/needsLines";
import { ProblemCards } from "../../../overview/ProblemCards";
import { useHeadline } from "../../../overview/useHeadline";
import "../../../overview/headline.css";
import { ScreenBar } from "../../../ui/ScreenBar";
import { ZoomCanvas } from "../../../ui/ZoomCanvas";
import { useViewMode } from "../../../ui/ViewToggle";
import { HiddenPanels, PanelsToggle, useEmptyPanels } from "../../../session/EmptyPanels";
import { BusyBox } from "../../../ui/BusyBox";
import { useConsoleForm } from "../useConsoleForm";
import "./cityHome.css";

/** Where the City keeps the topology map a person chose, in this browser (ADR 0078). */
export const cityMapKey = "veyra.city.topologyMap";

/** How far the pointer moves on the ground, in tiles, before a press becomes a drag. */
const dragThreshold = 0.15;

/** How far an arrow key moves a building or a district, in tiles. */
const arrowStep = 0.5;

/** A building or a district being dragged in the city's edit mode, or a district's corner (VEY-224). */
interface CityDrag {
  /** What moves: a block, a zone, or a zone's size. */
  kind: "block" | "group" | "resize";
  /** The building's node ID or the district's zone ID. */
  id: string;
  /** The city's drawing, for the pointer's place on the ground. */
  svg: SVGSVGElement | null;
  /** Where the pointer went down, on the ground, in tiles. */
  start: Point;
  /** How far it has moved, in tiles. */
  by: Point;
  /** Whether it moved far enough to count as a drag rather than a click. */
  moved: boolean;
}

/**
 * The topology map with a drag in the city made on it, in map units: a building moves its block, a district's name
 * its zone with what the zone holds, and a district's front corner the zone's size.
 *
 * @param map - The map before the drag.
 * @param drag - The drag, or null.
 * @param blocks - Each building's block, by the building's node ID.
 * @returns The map after it, or the same map when nothing moved.
 */
function draggedMap(
  map: TopologyMapDocument,
  drag: CityDrag | null,
  blocks: ReadonlyMap<string, string>,
): TopologyMapDocument {
  if (!drag?.moved) {
    return map;
  }

  const by = mapMoveOf(drag.by);

  if (drag.kind === "block") {
    const block = blocks.get(drag.id);

    return block ? moveBlock(map, block, by.x, by.y) : map;
  }

  if (drag.kind === "group") {
    return moveZone(map, drag.id, by.x, by.y);
  }

  const zone = map.zones.find((one) => one.id === drag.id);

  return zone ? resizeZone(map, zone.id, zone.width + by.x, zone.height + by.y) : map;
}

/**
 * The topology maps a person may see, and the one the City draws: the one they chose while it exists, or the first.
 *
 * @param enabled - Whether the person's teams open the topology maps (ADR 0079); without them nothing is read.
 * @returns The maps, or null before they are read; why they could not be; the map drawn; and a way to choose.
 */
function useCityMap(enabled: boolean): {
  maps: TopologyMapSummary[] | null;
  failed: string | null;
  id: string | null;
  choose(id: string): void;
} {
  const { maps, failed } = useTopologyMaps(enabled);
  const [chosen, setChosen] = useState(() => localStorage.getItem(cityMapKey) ?? "");

  return {
    maps,
    failed,
    id: maps?.some((one) => one.id === chosen) ? chosen : (maps?.[0]?.id ?? null),
    choose: (id) => {
      localStorage.setItem(cityMapKey, id);
      setChosen(id);
    },
  };
}

/**
 * City's home (VEY-154, ADR 0052, ADR 0078): a topology map drawn as a city.
 *
 * - The City draws the topology map the person chose above it, kept in this browser: each zone a district and each
 *   block a building at the map's place. A linked block stands as tall and as lit as its calls and burns or glows with
 *   its alerts; a block only drawn stands as glass. "Open its page" opens the map.
 * - The header says in one sentence how many blocks of the map are on fire, glowing, and calm, with the Overview's
 *   figures: four in Simple and eight in Advanced. The sentence is words, so Simple shows no more than four figures.
 * - The city, on the zoom canvas, shows the selected alert's way from the users in red, along the map's lines. Every
 *   building opens its drawer, and the pointer and the keyboard show its values.
 * - Needs you lists the open alerts as the bell numbers them. Choosing one draws its way.
 * - Advanced adds the districts with their health, the streets' rates, and the legend.
 *
 * On a phone, Needs you comes first, and the city opens at 100% on the first alert's building.
 *
 * People whose teams edit topology maps move buildings and districts, and resize districts, in Advanced on a desktop:
 * one Save writes the topology map, so its page shows the same. Everything else about a map is drawn on its page.
 */
export function CityHome() {
  const { status } = useShell();
  const [mode] = useViewMode();
  // What needs you, as the Overview's cards say it, under the skyline (ADR 0081).
  const { headline, refresh } = useHeadline(status.environment, mode);
  const [params] = useSearchParams();
  // An empty Districts panel is hidden unless the person shows them all; Needs you never is (ADR 0054).
  const { panels } = useEmptyPanels();
  const pane = useRef<HTMLElement>(null);
  const advanced = mode === "advanced";
  const phone = useConsoleForm() === "drawer";
  const alerts = useMemo(
    () =>
      (status.snapshot?.alerts ?? [])
        .filter((alert) => alert.n !== null)
        .sort((one, other) => (one.n ?? 0) - (other.n ?? 0)),
    [status.snapshot],
  );
  const [chosen, setChosen] = useState<string | null>(null);
  const alert = alerts.find((one) => one.id === chosen) ?? alerts[0] ?? null;
  const pathNode = alert && alert.kind !== "host" ? nodeOfAlert(alert) : null;
  const [selected, setSelected] = useState<string | null>(null);
  const mayViewMaps = useMayView("topology-maps");
  const { maps, failed, id, choose } = useCityMap(mayViewMaps);
  const { data: view, error: readError, reload } = useTopologyMapView(id);
  const draft = useDraft();
  const saveMap = useSaveTopologyMap();
  const [cityDrag, setCityDrag] = useState<CityDrag | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const justDragged = useRef(false);
  const map = draft.map ?? view?.map ?? null;
  const blocks = useMemo(
    () => new Map([...cityNodeIds(map ?? { blocks: [] })].map(([block, node]) => [node, block])),
    [map],
  );
  // While a drag goes on, the city stands as it would when let go.
  const city = useMemo(
    () => (view && map ? cityOfMap({ ...view, map: draggedMap(map, cityDrag, blocks) }, pathNode, selected) : null),
    [view, map, cityDrag, blocks, pathNode, selected],
  );
  // Teams that edit topology maps arrange them here too (ADR 0078), in Advanced on a desktop.
  const mayEdit = useMayEdit("topology-maps") && advanced && !phone && view !== null;
  const editing = draft.map !== null;
  const error = failed ?? readError;
  const pick = (node: string) => {
    setTip(null);

    if (justDragged.current) {
      justDragged.current = false;

      return;
    }

    setSelected((now) => (now === node ? null : node));
  };
  const startDrag = (kind: CityDrag["kind"], target: string, event: ReactPointerEvent<SVGElement>) => {
    const svg = (event.currentTarget as SVGElement).ownerSVGElement;
    const start = groundAt(event, svg);

    if (!editing || event.button !== 0 || !start) {
      return;
    }

    if (kind === "resize") {
      event.stopPropagation();
    }

    setCityDrag({ kind, id: target, svg, start, by: { x: 0, y: 0 }, moved: kind === "resize" });
  };
  const cityEdit: CityEdit | null = editing
    ? {
        onBuildingDown: (node, event) => startDrag("block", node, event),
        onDistrictDown: (zone, event) => startDrag("group", zone, event),
        onResizeDown: (zone, event) => startDrag("resize", zone, event),
      }
    : null;
  const { change, undo, redo } = draft;
  const save = async () => {
    if (!draft.map) {
      return;
    }

    setSaving(true);
    setSaveError(null);

    const refused = await saveMap(draft.map);
    setSaving(false);

    if (refused) {
      setSaveError(refused);
    } else {
      draft.start(null);
      reload();
    }
  };

  // A drag follows the pointer on the ground, and is written to the draft when let go (VEY-224).
  useEffect(() => {
    if (!cityDrag) {
      return undefined;
    }

    const move = (event: PointerEvent) => {
      const at = groundAt(event, cityDrag.svg);

      if (at) {
        const by = { x: at.x - cityDrag.start.x, y: at.y - cityDrag.start.y };
        setCityDrag({ ...cityDrag, by, moved: cityDrag.moved || Math.hypot(by.x, by.y) > dragThreshold });
      }
    };
    const up = () => {
      if (cityDrag.moved) {
        justDragged.current = cityDrag.kind !== "resize";
        window.setTimeout(() => {
          justDragged.current = false;
        }, 0);
        change((before) => draggedMap(before, cityDrag, blocks));
      }

      setCityDrag(null);
    };
    const cancel = () => setCityDrag(null);

    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cancel);

    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cancel);
    };
  }, [cityDrag, blocks, change]);

  // Edit mode's keys, as on the map's page: Ctrl+Z and Ctrl+Y, and the arrow keys move the focused building or
  // district; with Alt they resize the district.
  useEffect(() => {
    if (!editing) {
      return undefined;
    }

    const onKey = (event: KeyboardEvent) => {
      const target = event.target as Element | null;

      if (target?.closest?.("input, textarea, select")) {
        return;
      }

      const key = event.key.toLowerCase();

      if ((event.ctrlKey || event.metaKey) && (key === "z" || key === "y")) {
        event.preventDefault();

        if (key === "y" || event.shiftKey) {
          redo();
        } else {
          undo();
        }

        return;
      }

      const arrows: Record<string, Point> = {
        ArrowLeft: { x: -1, y: 0 },
        ArrowRight: { x: 1, y: 0 },
        ArrowUp: { x: 0, y: -1 },
        ArrowDown: { x: 0, y: 1 },
      };
      const step = arrows[event.key];
      const nodeId = target?.closest?.("[data-node]")?.getAttribute("data-node");
      const groupId = target?.closest?.("[data-group]")?.getAttribute("data-group");

      if (!step || (!nodeId && !groupId)) {
        return;
      }

      event.preventDefault();
      const drag: CityDrag = {
        kind: nodeId ? "block" : event.altKey ? "resize" : "group",
        id: (nodeId ?? groupId) as string,
        svg: null,
        start: { x: 0, y: 0 },
        by: { x: step.x * arrowStep, y: step.y * arrowStep },
        moved: true,
      };

      change((before) => draggedMap(before, drag, blocks));
    };

    document.addEventListener("keydown", onKey);

    return () => document.removeEventListener("keydown", onKey);
  }, [editing, blocks, change, undo, redo]);
  const figures = useCityFigures();
  const badges = useMemo(() => badgesOf(alerts), [alerts]);
  const [tip, setTip] = useState<CityTip | null>(null);
  const building = city?.buildings.find((one) => one.nodeId === selected) ?? null;
  const group = city && !building && selected ? groupOf(city.model, selected) : null;
  const page = id ? `/topology/${encodeURIComponent(id)}` : "/topology";

  return (
    <main className="ch" data-view={mode} data-panels={panels}>
      <ScreenBar trail={[{ label: "City" }]} view>
        <PanelsToggle />
      </ScreenBar>
      <header className="ch-head">
        <div className="ch-title">
          <p className="ch-where">
            <b>{status.environment ?? "Every environment"}</b> · {view ? view.map.name : "the city"}
          </p>
          <div className="ch-state">
            {/* One sentence of state (VEY-242): the counts are words, so the strip's four stay the only figures. */}
            <h1>
              <StateSentence city={city} />
            </h1>
            <HelpTip label="The city">
              The City draws a topology map: each zone is a district and each block a building, where the map places it.
              A building&apos;s shape is its kind, its height its calls, and its lit windows how busy it is. A critical
              alert burns and a warning glows; advice leaves it calm. A block only drawn on the map, which Veyra does
              not see, stands as glass. The streets are the map&apos;s lines, and the red line is the way of the chosen
              alert from the users to its cause.
            </HelpTip>
          </div>
        </div>
        <div className="ch-figures">
          <Figures overview={figures} />
        </div>
      </header>

      {editing && (
        <div className="ch-editing" role="group" aria-label="Arrange the map">
          <div className="ch-edit-tools">
            <button type="button" className="button small" disabled={!draft.canUndo} onClick={undo}>
              Undo
            </button>
            <button type="button" className="button small" disabled={!draft.canRedo} onClick={redo}>
              Redo
            </button>
            <span className="ch-edit-gap" />
            {saveError && (
              <span className="ch-edit-error" role="alert">
                {saveError}
              </span>
            )}
            <button
              type="button"
              className="button small"
              onClick={() => {
                draft.start(null);
                setSaveError(null);
              }}
            >
              Cancel
            </button>
            <button
              type="button"
              className="button small primary"
              disabled={!draft.dirty || saving}
              onClick={() => void save()}
            >
              {saving ? "Saving…" : "Save the map"}
            </button>
          </div>
          <p className="ch-editing-note">
            Drag a building or a district&apos;s name to move it, and a district&apos;s front corner to resize it; the
            arrow keys move the focused one. Save writes {view?.map.name ?? "the map"}, so its page shows the same.
            Everything else is drawn on <Link to={carryTime(page, params)}>its page</Link>.
          </p>
        </div>
      )}

      <div className="ch-body">
        <section className="ch-city" aria-label="The city">
          <div className="ch-city-bar">
            {mayEdit && !editing && (
              <button
                type="button"
                className="button small ch-edit advanced-only"
                onClick={() => view && draft.start(view.map)}
              >
                Edit
              </button>
            )}
            {maps && maps.length > 0 && id && (
              <div className="ch-seg ch-map">
                <label className="ch-seg-label" htmlFor="ch-map-pick">
                  Map
                </label>
                <select
                  id="ch-map-pick"
                  className="ch-map-pick"
                  aria-label="Which topology map"
                  value={id}
                  disabled={editing}
                  onChange={(event) => {
                    choose(event.target.value);
                    setSelected(null);
                  }}
                >
                  {maps.map((one) => (
                    <option key={one.id} value={one.id}>
                      {one.name}
                    </option>
                  ))}
                </select>
                <Link className="ch-map-open" to={carryTime(page, params)}>
                  Open its page<span aria-hidden="true"> →</span>
                </Link>
              </div>
            )}
          </div>
          {city && city.buildings.length > 0 ? (
            <ZoomCanvas
              label="The city"
              size={cityBounds(city)}
              opensAt={phone ? firstAlertPoint(city, alerts) : null}
              className="ch-canvas"
              pan={!editing}
            >
              {(zoom) => (
                <CityMap
                  city={city}
                  zoom={zoom}
                  badges={badges}
                  selected={selected}
                  advanced={advanced}
                  onSelect={pick}
                  onTip={setTip}
                  edit={cityEdit}
                  title={view?.map.name ?? null}
                  selectedGroup={group?.id ?? null}
                  onSelectGroup={pick}
                />
              )}
            </ZoomCanvas>
          ) : !mayViewMaps ? (
            <NoMap empty={false} closed />
          ) : error ? (
            <p className="ch-empty">The city cannot be read: {error}</p>
          ) : maps === null || (id !== null && !city) ? (
            <BusyBox message="Reading the city…" />
          ) : (
            <NoMap empty={id !== null} />
          )}
          <Legend />
          {tip && <Tip tip={tip} />}
          {city && building && !editing && (
            <CityDrawer building={building} model={city.model} onClose={() => setSelected(null)} />
          )}
          {city && group && !editing && (
            <CityGroupDrawer group={group} model={city.model} onPick={setSelected} onClose={() => setSelected(null)} />
          )}
        </section>

        <aside ref={pane} className="ch-pane">
          <Needs alerts={alerts} chosen={alert} onChoose={(one) => setChosen(one.id)} />
          {city && <Districts city={city} />}
          <HiddenPanels root={pane} />
        </aside>
      </div>
      {headline && <ProblemCards headline={headline} advanced={mode === "advanced"} onChanged={refresh} />}
    </main>
  );
}

/**
 * What the City says without a map to draw, or with a map that has nothing on it: how to make one, for the people who
 * may, as the approved sketch shows (VEY-229). The way from the dependency map is offered only to those who may open
 * it, and a person whose teams do not open the topology maps is told so (ADR 0079).
 *
 * @param props - Whether the map drawn is empty, and whether the person's teams close the topology maps to them.
 * @returns The note.
 */
function NoMap({ empty, closed = false }: { empty: boolean; closed?: boolean }) {
  const [params] = useSearchParams();
  const may = useMayEdit("topology-maps");
  const mayDependencies = useMayView("topology");

  if (closed) {
    return (
      <div className="ch-nomap" role="region" aria-label="No topology map">
        <h2>No topology map to draw</h2>
        <p className="ch-nomap-note">
          The City draws a topology map. Your teams do not open the topology maps; ask an Admin for View on Topology
          maps.
        </p>
      </div>
    );
  }

  return (
    <div className="ch-nomap" role="region" aria-label={empty ? "Nothing on the map" : "No topology map"}>
      <h2>{empty ? "Nothing on this map yet" : "No topology map to draw yet"}</h2>
      <p>
        The City draws a topology map. Make one from the dependency map: choose a system or a block there and add it to
        a map with its neighbours, linked live. Or draw one by hand, zones and blocks Veyra does not see included.
      </p>
      {may ? (
        <p className="ch-nomap-actions">
          {mayDependencies && (
            <Link className="button primary" to={carryTime("/dependencies", params)}>
              Make one from the dependency map
            </Link>
          )}
          <Link className={mayDependencies ? "button" : "button primary"} to={carryTime("/topology", params)}>
            Draw one by hand
          </Link>
        </p>
      ) : (
        <p className="ch-nomap-note">Ask an Admin, or someone whose team edits topology maps, to make one.</p>
      )}
    </div>
  );
}

/**
 * How the map stands, in one sentence (VEY-242): how many of its blocks burn, glow, and are calm, as words rather
 * than three more figures beside the strip's four. A count above nothing takes its colour, so fire still reads red.
 *
 * @param props.city - The city drawn, while it is read null.
 * @returns The sentence.
 */
function StateSentence({ city }: { city: City | null }) {
  if (!city) {
    return <>Reading the map…</>;
  }

  const total = city.criticals + city.warnings + city.calm;
  const toned = (count: number, words: string, tone: string) => (
    <span className={count > 0 ? `ch-state-${tone}` : undefined}>
      {count} {words}
    </span>
  );

  return (
    <>
      {total} {total === 1 ? "block" : "blocks"} on the map: {toned(city.criticals, "on fire", "fire")},{" "}
      {toned(city.warnings, "glowing", "glow")}, and {city.calm} calm.
    </>
  );
}

/** Props for {@link Needs}. */
interface NeedsProps {
  /** The open alerts, numbered as the bell counts them. */
  alerts: HomeAlert[];
  /** The alert whose way the city draws. */
  chosen: HomeAlert | null;
  /** Draws another alert's way. */
  onChoose(alert: HomeAlert): void;
}

/**
 * Needs you: the open alerts, each with its number on its building; the chosen one says what it means, and opens the
 * thing it is about and its incident when it shares one with other alerts (ADR 0058).
 */
function Needs({ alerts, chosen, onChoose }: NeedsProps) {
  const [params] = useSearchParams();
  const now = new Date();
  const criticals = alerts.filter((alert) => alert.severity === "Critical").length;
  const warnings = alerts.filter((alert) => alert.severity === "Warning").length;
  const advice = alerts.length - criticals - warnings;

  return (
    <section className="ch-panel ch-needs" aria-labelledby="ch-needs-title">
      <div className="ch-panel-head">
        <h2 id="ch-needs-title">Needs you</h2>
        {criticals > 0 && <span className="ch-pill fire">{criticals} critical</span>}
        {warnings > 0 && (
          <span className="ch-pill glow">
            {warnings} {warnings === 1 ? "warning" : "warnings"}
          </span>
        )}
        {advice > 0 && <span className="ch-pill advice">{advice} advice</span>}
        <HelpTip label="Needs you">
          The open alerts, critical first, numbered as the bell counts them; each number stands on its building in the
          city. Choose one to draw its way from the users to its cause in red.
        </HelpTip>
      </div>
      {alerts.length === 0 ? (
        <p className="ch-empty-line">Nothing needs you: every building is calm.</p>
      ) : (
        <ol className="ch-needs-list">
          {alerts.map((alert) => {
            const on = alert.id === chosen?.id;

            return (
              <li key={alert.id} className={`${needsTone(alert.severity)}${on ? " on" : ""}`}>
                <LevelMark level={alert.severity} n={alert.n} />
                <button type="button" className="ch-needs-what" aria-pressed={on} onClick={() => onChoose(alert)}>
                  <b>{subjectLabel(alert)}</b>
                  <small>{ruleSummary(alert.rule, alert.threshold, alert.windowSeconds)}</small>
                </button>
                <span className="ch-needs-value">
                  <b>{formatMeasure(alert.rule, alert.value)}</b>
                  <small>{formatAge(alert.since, now)}</small>
                </span>
                {on && (
                  <div className="ch-needs-why">
                    <p>{ruleSentence(alert.rule, alert.severity, alert.threshold, alert.windowSeconds)}</p>
                    <p className="ch-needs-links">
                      <Link to={carryTime(alertFixPath(alert.id), params)} aria-label="What it means and how to fix it">
                        How to fix<span aria-hidden="true"> ›</span>
                      </Link>
                      {alert.incidentId && alerts.filter((one) => one.incidentId === alert.incidentId).length > 1 && (
                        <Link to={carryTime(incidentPath(alert.incidentId), params)}>
                          Open its incident<span aria-hidden="true"> ›</span>
                        </Link>
                      )}
                      <Link to={carryTime(alertTarget(alert), params)}>
                        Open {subjectLabel(alert)}
                        <span aria-hidden="true"> ›</span>
                      </Link>
                    </p>
                  </div>
                )}
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}

/** The districts with their health (Advanced). */
function Districts({ city }: { city: City }) {
  return (
    <section data-panel className="ch-panel ch-districts advanced-only" aria-labelledby="ch-districts-title">
      <div className="ch-panel-head">
        <h2 id="ch-districts-title">Districts</h2>
        <HelpTip label="Districts">
          Each district is one zone of the topology map, with how many of its blocks are on fire, glowing, and calm.
          Choose the map above the city; its page draws the same zones.
        </HelpTip>
      </div>
      {city.districts.length === 0 ? (
        <p className="ch-empty-line" data-panel-empty>
          No district: the map has no zones yet.
        </p>
      ) : (
        <ul className="ch-district-list">
          {city.districts.map((district) => (
            <DistrictRow key={district.id} district={district} />
          ))}
        </ul>
      )}
    </section>
  );
}

/** How an open alert stands in Needs you: on fire when critical, glowing at warning, blue for advice (ADR 0061). */
function needsTone(severity: AlertSeverity): "fire" | "glow" | "advice" {
  switch (severity) {
    case "Critical":
      return "fire";
    case "Warning":
      return "glow";
    case "Advice":
      return "advice";
  }
}

/** One district: its bar of fire, glow, and calm, and how many are calm. */
function DistrictRow({ district }: { district: CityDistrict }) {
  const total = district.criticals + district.warnings + district.calm;
  const share = (count: number) => `${total === 0 ? 0 : (count / total) * 100}%`;
  const words =
    [
      district.criticals > 0 ? `${district.criticals} on fire` : null,
      district.warnings > 0 ? `${district.warnings} glowing` : null,
      district.state === "critical" ? "the host on fire" : district.state === "warning" ? "the host glowing" : null,
    ]
      .filter(Boolean)
      .join(" · ") || "all calm";

  return (
    <li className="ch-district">
      <span className="ch-district-name">{district.name}</span>
      <span className="ch-bar" aria-hidden="true">
        <i className="fire" style={{ width: share(district.criticals) }} />
        <i className="glow" style={{ width: share(district.warnings) }} />
        <i className="calm" style={{ width: share(district.calm) }} />
      </span>
      <span className="ch-district-count">
        {district.calm}/{total}
      </span>
      <span className="ch-district-words">{words}</span>
    </li>
  );
}

/** What the city's parts mean (Advanced). */
function Legend() {
  return (
    <ul className="ch-legend advanced-only" aria-label="Legend">
      <li>
        <i className="calm" /> Height: calls per second
      </li>
      <li>
        <i className="lit" /> Lit windows: how busy
      </li>
      <li>
        <i className="fire" /> On fire: a critical alert
      </li>
      <li>
        <i className="glow" /> Glowing: a warning
      </li>
      <li>
        <i className="street" /> Streets: calls between districts
      </li>
      <li>
        <i className="path" /> Red line: the chosen alert's way
      </li>
    </ul>
  );
}

/** A building's values, where the pointer or the focus is. */
function Tip({ tip }: { tip: CityTip }) {
  const { building, node } = tip;

  return (
    <div className="ch-tip" role="status" style={{ left: tip.at.x + 14, top: tip.at.y + 14 }}>
      <p className="ch-tip-kind">{node?.label ?? building.kind}</p>
      <p className="ch-tip-name">{building.name}</p>
      {building.ghost || !node ? (
        <p className="ch-tip-note">Not seen in this range</p>
      ) : (
        <dl>
          <dt>Calls</dt>
          <dd>{node.callsPerSecond === null ? "—" : `${rateWords(node.callsPerSecond)}/s`}</dd>
          <dt>Errors</dt>
          <dd>{node.errorRatio === null ? "—" : `${(node.errorRatio * 100).toFixed(1)}%`}</dd>
          <dt>p95</dt>
          <dd>
            {node.p95Ms === null
              ? "—"
              : node.p95Ms >= 1000
                ? `${(node.p95Ms / 1000).toFixed(1)} s`
                : `${Math.round(node.p95Ms)} ms`}
          </dd>
          <dt>Open alerts</dt>
          <dd>{node.alerts}</dd>
        </dl>
      )}
    </div>
  );
}

/**
 * Where the city opens on a phone: the first alert's building, or its host's district, a little above its foot so the
 * building and its badge show; the middle of the city without one.
 */
function firstAlertPoint(city: City, alerts: HomeAlert[]): { x: number; y: number } {
  const bounds = cityBounds(city);
  const first = alerts[0] ? nodeOfAlert(alerts[0]) : null;
  const building = city.buildings.find((one) => one.nodeId === first);
  const district = city.districts.find((one) => one.id === first);
  const at = building
    ? project(building.x + 1, building.y + 1)
    : district
      ? project(district.x + district.width / 2, district.y + district.depth / 2)
      : project(city.width / 2, city.depth / 2);

  return { x: at.x - bounds.x, y: at.y - bounds.y - 40 };
}
