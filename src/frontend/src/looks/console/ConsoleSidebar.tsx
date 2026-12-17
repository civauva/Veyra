import type { Ref } from "react";
import { Link, useLocation, useSearchParams } from "react-router";

import type { BlockHealth, Session } from "../../api/types";
import type { AlertCounts } from "../../app/alertCounts";
import { navFor, type NavGroup, type NavItem } from "../../app/look";
import type { RouteId } from "../../app/routes";
import type { ShellStatus } from "../../app/shellContext";
import { carryTime } from "../../time/carryTime";
import { useAgentsSummary } from "../../app/useAgentsSummary";
import { mayReach } from "../../session/access";
import { ThingLabel } from "../../things/ThingName";
import { countAll, useThingCounts } from "../../things/useThingCounts";
import { BrandMark } from "../../ui/BrandMark";
import { fromMenu } from "../../ui/wayBack";
import { ConsoleIcon, type ConsoleIconName } from "./ConsoleIcon";
import { currentEntry, healthMarks, kindCounts, pinIcons, usePins, type Pin } from "./menuParts";
import { consoleNav } from "./nav";
import type { ConsoleForm } from "./useConsoleForm";

/** Props for {@link ConsoleSidebar}. */
interface ConsoleSidebarProps {
  /** The signed-in person, whose areas decide which entries show (ADR 0047). */
  session: Session;
  /** The shared status, for the foot's connection line. */
  status: ShellStatus;
  /** How to draw it. */
  form: ConsoleForm;
  /** In the drawer form, whether the drawer is open. */
  open: boolean;
  /** Closes the drawer. */
  onClose(): void;
  /** The drawer's close button, which gets the focus when the drawer opens. */
  closeRef: Ref<HTMLButtonElement>;
  /** The open alerts, counted beside the Overview; null before the first snapshot. */
  counts: AlertCounts | null;
  /** The version this page runs, at the foot; null before it is known (VEY-82). */
  version: string | null;
  /** Whether a newer version runs, which marks the version. */
  newer: boolean;
  /** Opens the release notes. */
  onNotes(): void;
  /** The menu to draw: Console's own, or City's, which draws this sidebar as its drawer (ADR 0053). */
  nav?: NavGroup[];
  /** The home's picture: Console's Overview, or City's buildings. */
  homeIcon?: ConsoleIconName;
}

/** Each menu entry's picture, shared by Console's sidebar and City's menu bar (ADR 0053). */
export const consoleIcons: Partial<Record<RouteId, ConsoleIconName>> = {
  home: "overview",
  logs: "search",
  traces: "traces",
  metrics: "metrics",
  services: "services",
  "front-ends": "monitor",
  hosts: "hosts",
  databases: "database",
  jobs: "jobs",
  uptime: "activity",
  containers: "container",
  incidents: "incidents",
  issues: "issues",
  advice: "bulb",
  alerts: "alerts",
  integrations: "integrations",
  keys: "keys",
  users: "users",
  notifications: "notifications",
  settings: "settings",
};

/**
 * The Console sidebar (ADR 0058): the V mark and the name; the Overview, with the open alerts; the Inventory, each
 * kind with how many there are and "All" for every one; the things the person pinned, each with its state; Explore and
 * Settings. The open screen's entry is marked, and a pinned thing's page marks its pin. At its foot, whether Veyra is
 * answering, for Admins how many agents are connected, and the version, which opens the release notes. Labelled on
 * desktops; icons with their names on hover and focus on tablets; a drawer on phones.
 */
export function ConsoleSidebar({
  session,
  status,
  form,
  open,
  onClose,
  closeRef,
  counts,
  version,
  newer,
  onNotes,
  nav = consoleNav,
  homeIcon = "overview",
}: ConsoleSidebarProps) {
  const groups = navFor({ nav }, session);
  const { counts: things } = useThingCounts(status.environment);
  const { pins, states } = usePins(session, counts);
  const current = currentEntry(useLocation().pathname, groups, pins);
  const seesAgents = mayReach(session, "settings");
  const agents = useAgentsSummary(seesAgents);
  const answering = status.error === null;

  return (
    <nav
      id="cn-sidebar"
      className={["cn-side", `cn-side-${form}`, form === "drawer" && open ? "open" : ""].filter(Boolean).join(" ")}
      aria-label="Main"
      inert={form === "drawer" && !open}
    >
      <div className="cn-brand-row">
        <Link to="/" state={fromMenu} className="cn-brand">
          <BrandMark className="cn-lockup" height={30} />
          <BrandMark className="cn-mini-mark" variant="mark" height={22} />
          <span className="visually-hidden">Veyra home</span>
        </Link>
        {form === "drawer" && (
          <button ref={closeRef} type="button" className="cn-icon" aria-label="Close the menu" onClick={onClose}>
            <ConsoleIcon name="close" size={16} />
          </button>
        )}
      </div>
      {groups.map((group, index) => {
        const list = group.pinned ? (
          <PinList pins={pins} states={states} current={current} />
        ) : (
          <ul className="cn-list">
            {group.items.map((item) => {
              const kind = kindCounts[item.route.id];

              return (
                <Entry
                  key={item.route.id}
                  item={item}
                  current={current === item.route.id}
                  counts={item.route.id === "home" ? counts : null}
                  total={kind && things ? things[kind] : null}
                  homeIcon={homeIcon}
                />
              );
            })}
          </ul>
        );

        if (!group.title) {
          return (
            <div key={`group-${index}`} className="cn-group">
              {list}
            </div>
          );
        }

        const titleId = `cn-group-${group.title.toLowerCase()}`;

        return (
          <section key={titleId} className="cn-group" aria-labelledby={titleId}>
            <div className="cn-group-head">
              <p id={titleId} className="cn-group-title">
                {group.title}
              </p>
              {group.all && <AllLink path={group.all.path} total={things ? countAll(things) : null} />}
            </div>
            {list}
          </section>
        );
      })}
      <div className="cn-foot">
        <p>
          <span className={answering ? "cn-dot ok" : "cn-dot bad"} aria-hidden="true" />
          <span className="cn-foot-text">{answering ? "Connected" : "Veyra is not answering"}</span>
        </p>
        {/* The agents' and the version's lines hold their places until they arrive, so the foot does not move as the
            page opens (VEY-171). */}
        {agents ? (
          <p>
            <span className={agents.agentsOnline < agents.agents ? "cn-dot warn" : "cn-dot ok"} aria-hidden="true" />
            <span className="cn-foot-text">
              {agents.agentsOnline} of {agents.agents} {agents.agents === 1 ? "agent" : "agents"} connected
            </span>
          </p>
        ) : (
          seesAgents && <FootPlaceholder words="0 of 0 agents connected" />
        )}
        {version ? (
          <p>
            <button
              type="button"
              className={newer ? "cn-version newer" : "cn-version"}
              aria-label={`Veyra ${version}: what's new${newer ? ", a newer version is ready" : ""}`}
              onClick={onNotes}
            >
              <span className="cn-foot-text">Veyra </span>
              {version}
            </button>
          </p>
        ) : (
          <FootPlaceholder words="0.0.0" button />
        )}
      </div>
    </nav>
  );
}

/**
 * The place of a line of the sidebar's foot that has not arrived yet (VEY-171): as tall as the line, unseen, and left
 * out for screen readers.
 *
 * @param props.words - Words as long as the line's, to take its height.
 * @param props.button - Whether the line is the version's button, which is taller than text and, like it, has no dot
 * and keeps only the number in the narrow sidebar, so it wraps no differently.
 */
function FootPlaceholder({ words, button = false }: { words: string; button?: boolean }) {
  return (
    <p className="cn-foot-wait" aria-hidden="true">
      {button ? (
        <span className="cn-version">
          <span className="cn-foot-text">Veyra </span>
          {words}
        </span>
      ) : (
        <>
          <span className="cn-dot" />
          <span className="cn-foot-text">{words}</span>
        </>
      )}
    </p>
  );
}

/**
 * A group's link to all its things, with how many there are.
 *
 * @param props.path - Where all of them are listed.
 * @param props.total - How many; null until counted.
 */
function AllLink({ path, total }: { path: string; total: number | null }) {
  const [params] = useSearchParams();

  return (
    <Link className="cn-all" to={carryTime(path, params)} state={fromMenu}>
      {total === null ? "All" : `All ${total}`}
    </Link>
  );
}

/** Props for {@link PinList}. */
interface PinListProps {
  /** The pinned things, in the order pinned. */
  pins: Pin[];
  /** Each one's health by id; missing until read. */
  states: Map<string, BlockHealth>;
  /** The marked entry. */
  current: string | null;
}

/**
 * The things a person pinned (ADR 0058), each opening its page with the range kept, and its state as a dot and in
 * words for screen readers; how to pin one when none is.
 */
function PinList({ pins, states, current }: PinListProps) {
  const [params] = useSearchParams();

  if (pins.length === 0) {
    return <p className="cn-pin-hint">Pin a service, host, or database from its page.</p>;
  }

  return (
    <ul className="cn-list">
      {pins.map((pin) => {
        const health = states.get(pin.id);
        const marked = current === `pin:${pin.id}`;

        return (
          <li key={pin.id}>
            <Link
              to={carryTime(pin.path, params)}
              state={fromMenu}
              className={marked ? "cn-item active" : "cn-item"}
              aria-current={marked ? "page" : undefined}
            >
              <ConsoleIcon name={pinIcons[pin.thing.kind]} className="cn-item-icon" />
              <span className="cn-label">
                <ThingLabel thing={pin.thing} />
              </span>
              {health && (
                <>
                  <span className={`${healthMarks[health].dot} cn-pin-dot`} aria-hidden="true" />
                  <span className="visually-hidden">{healthMarks[health].word}</span>
                </>
              )}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

/** Props for {@link Entry}. */
interface EntryProps {
  /** The menu entry. */
  item: NavItem;
  /** Whether the open screen marks it. */
  current: boolean;
  /** The open alerts, for the Overview only. */
  counts: AlertCounts | null;
  /** How many things of its kind there are, for an Inventory entry; null for others and until counted. */
  total: number | null | undefined;
  /** The home's picture. */
  homeIcon: ConsoleIconName;
}

/**
 * One entry: its picture and name; for the Overview the open critical alerts and warnings, also in words for screen readers;
 * for a kind, how many there are.
 */
function Entry({ item, current, counts, total, homeIcon }: EntryProps) {
  const { route, label } = item;
  // Moving to another screen keeps the range on screen (ADR 0022).
  const [params] = useSearchParams();
  const describedBy = counts ? `cn-${route.id}-description` : undefined;

  return (
    <li>
      <Link
        to={carryTime(route.path, params)}
        state={fromMenu}
        className={current ? "cn-item active" : "cn-item"}
        aria-current={current ? "page" : undefined}
        aria-describedby={describedBy}
      >
        <ConsoleIcon
          name={(route.id === "home" ? homeIcon : consoleIcons[route.id]) ?? "overview"}
          className="cn-item-icon"
        />
        <span className="cn-label">{label}</span>
        {counts && counts.critical + counts.warning > 0 && (
          <span className="cn-counts" aria-hidden="true">
            {counts.critical > 0 && <em className="cn-count critical">{counts.critical}</em>}
            {counts.warning > 0 && <em className="cn-count warning">{counts.warning}</em>}
          </span>
        )}
        {total !== null && total !== undefined && <span className="cn-total">{total}</span>}
      </Link>
      {counts && (
        <span id={describedBy} className="visually-hidden">
          {counts.words}
        </span>
      )}
    </li>
  );
}
