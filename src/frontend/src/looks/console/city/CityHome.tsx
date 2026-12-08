import { useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router";

import { alertFixPath } from "../../../alerts/rulePath";
import { LevelMark } from "../../../alerts/LevelMark";
import { formatMeasure, ruleSentence, ruleSummary, subjectLabel } from "../../../alerts/ruleWords";
import type { AlertSeverity, City, CityDistrict, HomeAlert } from "../../../api/types";
import { useShell } from "../../../app/shellContext";
import { CityDrawer } from "../../../city/CityDrawer";
import { CityGroupDrawer } from "../../../city/CityGroupDrawer";
import { CityMap, rateWords, type CityTip } from "../../../city/CityMap";
import { badgesOf, cityBounds, nodeOfAlert, project } from "../../../city/iso";
import { useCity } from "../../../city/useCity";
import { useCityFigures } from "../../../city/useCityFigures";
import { formatAge } from "../../../home/homeFormat";
import { Figures } from "../../../overview/OverviewTiles";
import "../../../overview/overview.css";
import { useIsAdmin } from "../../../session/useIsAdmin";
import { carryTime } from "../../../time/carryTime";
import { groupOf, type GroupBy } from "../../../topology/topologyLayout";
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
 * buildings in systems, mark them critical, hide them, connect them, and pin them to their lots. One Save writes the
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
  const { data: city, error, reload } = useCity({ group: groupBy, path: pathNode, focus: selected });
  const edit = useTopologyEdit(reload);
  const draft = edit.draft;
  const [tool, setTool] = useState<EditTool>("select");
  const [selection, setSelection] = useState<EditSelection>(null);
  const [dialog, setDialog] = useState<EditDialog>(null);
  const [pendingFrom, setPendingFrom] = useState<string | null>(null);
  const picked = selection?.kind === "nodes" ? selection.ids : [];
  // Only Admins change the topology (ADR 0047), as on the map, whatever the server says the role may do.
  const admin = useIsAdmin();
  const mayEdit = admin && city?.model.mayEdit === true && advanced && !phone;
  const allPinned =
    draft !== null && picked.length > 0 && picked.every((id) => draft.nodes.find((one) => one.id === id)?.cityPinned);
  const leave = () => {
    setSelection(null);
    setDialog(null);
    setPendingFrom(null);
    setTool("select");
  };
  const pick = (id: string) => {
    setTip(null);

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

    if (!draft) {
      setSelected((now) => (now === id ? null : id));
    } else if (district?.kind === "system") {
      setSelection({ kind: "system", id });
    } else if (district?.kind === "host") {
      setSelection({ kind: "host", name: district.name });
    } else if (district) {
      const ids = city?.buildings.filter((one) => one.district === id).map((one) => one.nodeId) ?? [];
      setSelection(ids.length > 0 ? { kind: "nodes", ids } : null);
    }
  };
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
            allPinned={allPinned}
            onGroup={() => setDialog({ kind: "group", ids: picked })}
            onPin={() => edit.change(setNodes(draft, picked, { cityPinned: !allPinned }))}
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
              : "Choose a building to put it in a system, mark it critical, pin it to its lot, or hide it. The city takes its new shape when you save."}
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
                  selectedGroup={
                    draft
                      ? selection?.kind === "system"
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
                map={applyCatalog(city.model, draft)}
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
                placeOf={() => null}
                pin="lot"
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
