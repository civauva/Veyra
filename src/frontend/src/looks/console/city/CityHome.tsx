import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { Link, useSearchParams } from "react-router";

import { alertFixPath } from "../../../alerts/rulePath";
import { LevelMark } from "../../../alerts/LevelMark";
import { formatMeasure, ruleSentence, ruleSummary, subjectLabel } from "../../../alerts/ruleWords";
import type { AlertSeverity, City, CityDistrict, HomeAlert } from "../../../api/types";
import { useShell } from "../../../app/shellContext";
import { CityDrawer } from "../../../city/CityDrawer";
import { CityGroupDrawer } from "../../../city/CityGroupDrawer";
import { cityOf, mapMoveOf } from "../../../city/cityArrangement";
import { CityMap, rateWords, type CityEdit, type CityTip } from "../../../city/CityMap";
import { badgesOf, cityBounds, groundAt, nodeOfAlert, project, type Point } from "../../../city/iso";
import { useCity } from "../../../city/useCity";
import { useCityFigures } from "../../../city/useCityFigures";
import { formatAge } from "../../../home/homeFormat";
import { Figures } from "../../../overview/OverviewTiles";
import "../../../overview/overview.css";
import { useIsAdmin } from "../../../session/useIsAdmin";
import { carryTime } from "../../../time/carryTime";
import { groupOf, type GroupBy } from "../../../topology/topologyLayout";
import { arrange, rearrange, type Arrangement, type Rearrangement } from "../../../topology/arrangement";
import { arrangeCatalog } from "../../../topology/topologyArrange";
import { applyCatalog, setNodes } from "../../../topology/topologyCatalog";
import { TopologyEditBar, type EditTool } from "../../../topology/TopologyEditBar";
import { TopologyEditSide, type EditDialog, type EditSelection } from "../../../topology/TopologyEditSide";
import { useGroupBy } from "../../../topology/useGroupBy";
import { useTopologyEdit } from "../../../topology/useTopologyEdit";
import { HelpTip } from "../../../ui/HelpTip";
import { incidentPath } from "../../../incidents/incidentShape";
import { alertTarget } from "../../../overview/needsLines";
import { ScreenBar } from "../../../ui/ScreenBar";
import { ZoomCanvas } from "../../../ui/ZoomCanvas";
import { useViewMode } from "../../../ui/ViewToggle";
import { HiddenPanels, PanelsToggle, useEmptyPanels } from "../../../session/EmptyPanels";
import { BusyBox } from "../../../ui/BusyBox";
import { useConsoleForm } from "../useConsoleForm";
import "./cityHome.css";

/** How far the pointer moves on the ground, in tiles, before a press becomes a drag. */
const dragThreshold = 0.15;

/** How far an arrow key moves a building or a district, in tiles. */
const arrowStep = 0.5;

/** A building or a district being dragged in the city's edit mode, or a district's corner (VEY-224). */
interface CityDrag {
  /** What moves: a block, a group, or a group's size. */
  kind: "block" | "group" | "resize";
  /** The block's node ID or the group's ID. */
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
 * What a drag in the city changes in the shared arrangement, in map units.
 *
 * @param drag - The drag.
 * @param arrangement - The arrangement before it.
 * @returns The change, or null when nothing moved.
 */
function cityChange(drag: CityDrag | null, arrangement: Arrangement | null): Rearrangement | null {
  if (!drag?.moved || !arrangement) {
    return null;
  }

  const by = mapMoveOf(drag.by);

  if (drag.kind === "block") {
    const block = arrangement.blocks.get(drag.id);

    return block ? { blocks: new Map([[drag.id, { x: block.x + by.x, y: block.y + by.y }]]) } : null;
  }

  const group = arrangement.groups.find((one) => one.id === drag.id);

  if (!group) {
    return null;
  }

  return {
    groups: new Map([
      [
        drag.id,
        drag.kind === "group"
          ? { ...group, x: group.x + by.x, y: group.y + by.y }
          : { ...group, width: group.width + by.x, height: group.height + by.y },
      ],
    ]),
  };
}

/** The groupings of the districts, in words. */
const groupings: { value: GroupBy; label: string }[] = [
  { value: "system", label: "System" },
  { value: "host", label: "Host" },
  { value: "environment", label: "Environment" },
];

/**
 * City's home (VEY-154, ADR 0052): the estate as a city.
 *
 * - The header says how many blocks are on fire, glowing, and calm, with the Overview's figures: four in Simple and
 *   eight in Advanced.
 * - The city, on the zoom canvas, shows the selected alert's way from the users in red. Every building opens its
 *   drawer, and the pointer and the keyboard show its values.
 * - Needs you lists the open alerts as the bell numbers them. Choosing one draws its way.
 * - Advanced adds the choice of districts (by system, host, or environment, shared with the map), the districts with
 *   their health, the streets' rates, and the legend.
 *
 * On a phone, Needs you comes first, and the city opens at 100% on the first alert's building.
 *
 * Admins edit the city in Advanced, on a desktop, with the map's own edit bar, panel, and draft (ADR 0052): put
 * buildings in systems, mark them critical, hide them, connect them, and move and resize buildings and districts on
 * the arrangement the map shares (VEY-224). One Save writes the
 * catalog for the map and the city alike, and the city is read again with the change in place.
 */
export function CityHome() {
  const { status } = useShell();
  const [mode] = useViewMode();
  // An empty Districts panel is hidden unless the person shows them all; Needs you never is (ADR 0054).
  const { panels } = useEmptyPanels();
  const pane = useRef<HTMLElement>(null);
  const advanced = mode === "advanced";
  const [groupBy, setGroupBy] = useGroupBy();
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
  const { data: served, error, reload } = useCity({ group: groupBy, path: pathNode, focus: selected });
  const edit = useTopologyEdit(reload);
  const draft = edit.draft;
  const [cityDrag, setCityDrag] = useState<CityDrag | null>(null);
  const [renaming, setRenaming] = useState(0);
  const justDragged = useRef(false);
  // The model drawn, the edit copy's in edit mode, and the arrangement it shares with the map (VEY-224).
  // Editing a fixed map shows the blocks left off it too, as the map does, so they can be placed (ADR 0074).
  const model = useMemo(() => {
    if (!served) {
      return null;
    }

    if (!draft) {
      return served.model;
    }

    const drawn = applyCatalog(served.model, draft);

    return { ...drawn, layout: drawn.layout === "fixed" ? ("fixed-new" as const) : drawn.layout };
  }, [served, draft]);
  const arrangement = useMemo(() => (model ? arrange(model, groupBy) : null), [model, groupBy]);
  // While a drag goes on, the city stands as it would when let go.
  const moving = cityChange(cityDrag, arrangement);
  const city = useMemo(() => {
    if (!served || !model || !arrangement) {
      return served;
    }

    const placed = moving && draft ? rearrange(draft, arrangement, moving) : null;
    const drawn = placed ? { ...model, groupPlaces: placed.groupPlaces, blockPlaces: placed.blockPlaces } : model;

    return cityOf(served, drawn, placed ? arrange(drawn, groupBy) : arrangement);
  }, [served, model, arrangement, moving, draft, groupBy]);
  const [tool, setTool] = useState<EditTool>("select");
  const [selection, setSelection] = useState<EditSelection>(null);
  const [dialog, setDialog] = useState<EditDialog>(null);
  const [pendingFrom, setPendingFrom] = useState<string | null>(null);
  const picked = selection?.kind === "nodes" ? selection.ids : [];
  // Only Admins change the topology (ADR 0047), as on the map, whatever the server says the role may do.
  const admin = useIsAdmin();
  const mayEdit = admin && city?.model.mayEdit === true && advanced && !phone;
  const anyPlaced = picked.some((id) => arrangement?.blocks.get(id)?.placed);
  const leave = () => {
    setSelection(null);
    setDialog(null);
    setPendingFrom(null);
    setTool("select");
  };
  const pick = (id: string) => {
    setTip(null);

    if (justDragged.current) {
      justDragged.current = false;

      return;
    }

    if (!draft) {
      setSelected((now) => (now === id ? null : id));
    } else if (tool === "connect" && pendingFrom === null) {
      setPendingFrom(id);
    } else if (tool === "connect" && pendingFrom !== null && pendingFrom !== id) {
      setDialog({ kind: "dependency", from: pendingFrom, to: id, replacing: null });
      setPendingFrom(null);
      setTool("select");
    } else {
      setSelection({ kind: "nodes", ids: [id] });
    }
  };
  // A district's name selects its group (VEY-211): its drawer, its blocks and blast radius lit; in edit mode, a system
  // or a host to edit, or an environment's blocks.
  const pickGroup = (id: string) => {
    const district = city?.districts.find((one) => one.id === id);
    setTip(null);

    if (justDragged.current) {
      justDragged.current = false;

      return;
    }

    if (!draft) {
      setSelected((now) => (now === id ? null : id));
    } else {
      setSelection(editGroupOf(id, district?.kind ?? null));
    }
  };
  const editGroupOf = (id: string, kind: string | null): EditSelection =>
    kind === "system"
      ? { kind: "system", id }
      : kind === "host"
        ? { kind: "host", name: id.slice("host:".length) }
        : { kind: "group", id };
  const startDrag = (kind: CityDrag["kind"], id: string, event: ReactPointerEvent<SVGElement>) => {
    const svg = (event.currentTarget as SVGElement).ownerSVGElement;
    const start = groundAt(event, svg);

    if (!draft || tool !== "select" || event.button !== 0 || !start) {
      return;
    }

    if (kind === "resize") {
      event.stopPropagation();
      setSelection(editGroupOf(id, city?.districts.find((one) => one.id === id)?.kind ?? null));
    }

    setCityDrag({ kind, id, svg, start, by: { x: 0, y: 0 }, moved: kind === "resize" });
  };
  const cityEdit: CityEdit | null = draft
    ? {
        onBuildingDown: (id, event) => startDrag("block", id, event),
        onDistrictDown: (id, event) => startDrag("group", id, event),
        onResizeDown: (id, event) => startDrag("resize", id, event),
        onRename: (id) => {
          setSelection(editGroupOf(id, city?.districts.find((one) => one.id === id)?.kind ?? null));
          setDialog(null);
          setRenaming((now) => now + 1);
        },
      }
    : null;
  const { change, undo, redo } = edit;

  // A drag follows the pointer on the ground, and is written to the edit copy when let go (VEY-224).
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
      const moved = cityChange(cityDrag, arrangement);

      if (cityDrag.moved && moved && draft && arrangement) {
        justDragged.current = cityDrag.kind !== "resize";
        window.setTimeout(() => {
          justDragged.current = false;
        }, 0);
        change(rearrange(draft, arrangement, moved));

        if (cityDrag.kind === "block") {
          setSelection({ kind: "nodes", ids: [cityDrag.id] });
        }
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
  }, [cityDrag, arrangement, draft, change]);

  // Edit mode's keys, as on the map: Ctrl+Z and Ctrl+Y, and the arrow keys move the focused building or district;
  // with Alt they resize the district.
  useEffect(() => {
    if (!draft || !arrangement) {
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
      const by = { x: step.x * arrowStep, y: step.y * arrowStep };
      const drag: CityDrag = {
        kind: nodeId ? "block" : event.altKey ? "resize" : "group",
        id: (nodeId ?? groupId) as string,
        svg: null,
        start: { x: 0, y: 0 },
        by,
        moved: true,
      };
      const moved = cityChange(drag, arrangement);

      if (moved) {
        change(rearrange(draft, arrangement, moved));
      }
    };

    document.addEventListener("keydown", onKey);

    return () => document.removeEventListener("keydown", onKey);
  }, [draft, arrangement, change, undo, redo]);
  const figures = useCityFigures();
  const badges = useMemo(() => badgesOf(alerts), [alerts]);
  const [tip, setTip] = useState<CityTip | null>(null);
  const building = city?.buildings.find((one) => one.nodeId === selected) ?? null;
  const group = city && !building && selected ? groupOf(city.model, selected) : null;

  return (
    <main className="ch" data-view={mode} data-panels={panels}>
      <ScreenBar trail={[{ label: "City" }]} view>
        <PanelsToggle />
      </ScreenBar>
      <header className="ch-head">
        <div className="ch-title">
          <p className="ch-where">
            <b>{status.environment ?? "Every environment"}</b> · the city
          </p>
          <h1>
            <Count value={city?.criticals} words="on fire" tone="fire" />
            <Count value={city?.warnings} words="glowing" tone="glow" />
            <Count value={city?.calm} words="calm" tone="calm" />
            <HelpTip label="The city">
              Every system is a building in its district: its shape is its kind, its height its calls, and its lit
              windows how busy it is. A critical alert burns and a warning glows; advice leaves it calm. The calls
              between districts run along the streets, and the red line is the way of the chosen alert from the users to
              its cause.
            </HelpTip>
          </h1>
        </div>
        <div className="ch-figures">
          <Figures overview={figures} />
        </div>
      </header>

      {draft && (
        <div className="ch-editing">
          <TopologyEditBar
            tool={tool}
            onTool={(next) => {
              setTool(next);
              setPendingFrom(null);
            }}
            selectedBlocks={picked.length}
            anyPlaced={anyPlaced}
            onGroup={() => setDialog({ kind: "group", ids: picked })}
            onPutBack={() => {
              if (arrangement) {
                change(rearrange(draft, arrangement, { blocks: new Map(picked.map((id) => [id, null])) }));
              }
            }}
            onArrange={(style) => {
              if (model) {
                change(arrangeCatalog(draft, model, groupBy, style, picked.length === 1 ? (picked[0] ?? null) : null));
                setSelection(null);
              }
            }}
            onHide={() => {
              edit.change(setNodes(draft, picked, { hidden: true }));
              setSelection(null);
            }}
            canUndo={edit.canUndo}
            canRedo={edit.canRedo}
            onUndo={edit.undo}
            onRedo={edit.redo}
            changes={edit.changes}
            saving={edit.saving}
            error={edit.error}
            onCancel={() => {
              edit.stop();
              leave();
            }}
            onSave={() => {
              void edit.save().then((saved) => saved && leave());
            }}
            narrow={false}
          />
          <p className="ch-editing-note">
            {tool === "connect"
              ? pendingFrom
                ? "Now choose the building it depends on."
                : "Choose the building that depends on another."
              : "Drag a building or a district's name to move it, and a district's front corner to resize it; the map shows the same. Choose a building to put it in a system, mark it critical, or hide it. Double-click a district's name to rename it."}
          </p>
        </div>
      )}

      <div className="ch-body">
        <section className="ch-city" aria-label="The city">
          <div className="ch-city-bar">
            {mayEdit && !draft && (
              <button
                type="button"
                className="button small ch-edit advanced-only"
                disabled={edit.starting}
                onClick={edit.start}
              >
                Edit
              </button>
            )}
            <div className="ch-seg advanced-only" role="group" aria-label="Districts by">
              <span className="ch-seg-label">Districts by</span>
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
          {city && city.buildings.length > 0 ? (
            <ZoomCanvas
              label="The city"
              size={cityBounds(city)}
              opensAt={phone ? firstAlertPoint(city, alerts) : null}
              className="ch-canvas"
              pan={!draft}
            >
              {(zoom) => (
                <CityMap
                  city={city}
                  zoom={zoom}
                  badges={badges}
                  selected={draft ? (pendingFrom ?? picked[0] ?? null) : selected}
                  advanced={advanced}
                  onSelect={pick}
                  onTip={setTip}
                  edit={cityEdit}
                  selectedGroup={
                    draft
                      ? selection?.kind === "system" || selection?.kind === "group"
                        ? selection.id
                        : selection?.kind === "host"
                          ? `host:${selection.name}`
                          : null
                      : (group?.id ?? null)
                  }
                  onSelectGroup={pickGroup}
                />
              )}
            </ZoomCanvas>
          ) : !city && !error ? (
            <BusyBox message="Reading the city…" />
          ) : (
            <p className="ch-empty">
              {error
                ? `The city cannot be read: ${error}`
                : "Nothing stands in the city yet: send traces or metrics, and every service, database, and host gets its building."}
            </p>
          )}
          <Legend />
          {tip && <Tip tip={tip} />}
          {city && building && !draft && (
            <CityDrawer building={building} model={city.model} onClose={() => setSelected(null)} />
          )}
          {city && group && !draft && (
            <CityGroupDrawer group={group} model={city.model} onPick={setSelected} onClose={() => setSelected(null)} />
          )}
          {city && draft && (
            <aside className="ch-edit-side" aria-label="Edit the city">
              <TopologyEditSide
                map={model ?? city.model}
                draft={draft}
                selection={selection}
                dialog={dialog}
                onChange={edit.change}
                onSelect={setSelection}
                onDialog={setDialog}
                onConnectFrom={(id) => {
                  setTool("connect");
                  setPendingFrom(id);
                }}
                arrangement={
                  arrangement ?? {
                    groupBy,
                    groups: [],
                    blocks: new Map(),
                    width: 0,
                    height: 0,
                    fresh: new Set(),
                    leftOut: [],
                  }
                }
                renaming={renaming}
                picture="city"
              />
            </aside>
          )}
        </section>

        <aside ref={pane} className="ch-pane">
          <Needs alerts={alerts} chosen={alert} onChoose={(one) => setChosen(one.id)} />
          {city && <Districts city={city} />}
          <HiddenPanels root={pane} />
        </aside>
      </div>
    </main>
  );
}

/** One of the header's counts. */
function Count({ value, words, tone }: { value: number | undefined; words: string; tone: string }) {
  return (
    <span className={`ch-count ${tone}`}>
      <b>{value ?? "–"}</b> {words}
    </span>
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
        <h2 id="ch-districts-title">Districts · by {city.group}</h2>
        <HelpTip label="Districts">
          Each district is one {city.group === "system" ? "system" : city.group} of the estate, with how many of its
          blocks are on fire, glowing, and calm. Choose how the city is grouped above it; the dependency map groups the
          same way.
        </HelpTip>
      </div>
      {city.districts.length === 0 ? (
        <p className="ch-empty-line" data-panel-empty>
          No district in this range: nothing stands in the city yet.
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
