import type { ReactNode } from "react";
import { Link, NavLink, useLocation, useSearchParams } from "react-router";

import type { Session } from "../../../api/types";
import type { AlertCounts } from "../../../app/alertCounts";
import { navFor, type NavItem } from "../../../app/look";
import { ThingLabel } from "../../../things/ThingName";
import { countAll, useThingCounts } from "../../../things/useThingCounts";
import { carryTime } from "../../../time/carryTime";
import { fromMenu } from "../../../ui/wayBack";
import { ConsoleIcon } from "../ConsoleIcon";
import { ConsoleMenu } from "../ConsoleMenu";
import { consoleIcons } from "../ConsoleSidebar";
import { currentEntry, healthMarks, isUnder, kindCounts, pinIcons, usePins } from "../menuParts";
import { cityNav } from "./nav";

/** Props for {@link CityMenuBar}. */
interface CityMenuBarProps {
  /** The signed-in person: the menu shows the screens their teams open, and their pins. */
  session: Session;
  /** The chosen environment, for the Inventory's counts; null for all. */
  environment: string | null;
  /** The open alerts, counted beside the City. */
  counts: AlertCounts | null;
  /** Whether Veyra answers, for the note at the foot of the last menu. */
  answering: boolean;
  /** Veyra's version, or null before it is known. */
  version: string | null;
  /** Whether a newer version is ready. */
  newer: boolean;
  /** Shows what is new in this version. */
  onNotes(): void;
}

/** One drop-down of the bar: its name, whether it holds the open screen, and its entries. */
interface BarMenu {
  /** Its name on the bar. */
  title: string;
  /** Whether it holds the open screen. */
  on: boolean;
  /** Its entries, given how to close it. */
  entries(close: () => void): ReactNode;
}

/**
 * City's menu across the top bar (ADR 0053, 0058): the city first, with the open alerts, then the menu's parts as
 * drop-downs: the Inventory, each kind with its count and "All"; the things the person pinned, with their states;
 * Explore; and Settings. The drop-down holding the open screen is marked, and every entry keeps the time range
 * (ADR 0022). The last one ends with whether Veyra answers and its version.
 *
 * @param props - The person, the environment, the alert counts, and Veyra's state and version.
 */
export function CityMenuBar({ session, environment, counts, answering, version, newer, onNotes }: CityMenuBarProps) {
  const groups = navFor({ nav: cityNav }, session);
  const [params] = useSearchParams();
  const { pathname } = useLocation();
  const { counts: things } = useThingCounts(environment);
  const { pins, states } = usePins(session, counts);
  const current = currentEntry(pathname, groups, pins);
  const open = counts && counts.critical + counts.warning > 0 ? counts : null;

  /** A drop-down's link to a screen, marked when it is open. */
  function entry(key: string, to: string, icon: ReactNode, label: ReactNode, on: boolean, close: () => void) {
    return (
      <li key={key}>
        <Link
          to={carryTime(to, params)}
          state={fromMenu}
          className={on ? "ct-entry on" : "ct-entry"}
          aria-current={on ? "page" : undefined}
          onClick={close}
        >
          {icon}
          {label}
        </Link>
      </li>
    );
  }

  /** An entry's own picture. */
  function iconOf(item: NavItem) {
    return <ConsoleIcon name={consoleIcons[item.route.id] ?? "overview"} className="ct-entry-icon" />;
  }

  const menus: BarMenu[] = groups.flatMap((group): BarMenu[] => {
    if (group.pinned) {
      return [
        {
          title: group.title ?? "Pinned",
          on: current?.startsWith("pin:") ?? false,
          entries: (close) =>
            pins.length === 0 ? (
              <p className="ct-drop-hint">Pin a service, host, or database from its page.</p>
            ) : (
              <ul className="ct-drop-list">
                {pins.map((pin) => {
                  const health = states.get(pin.id);

                  return entry(
                    pin.id,
                    pin.path,
                    <ConsoleIcon name={pinIcons[pin.thing.kind]} className="ct-entry-icon" />,
                    <>
                      <span>
                        <ThingLabel thing={pin.thing} />
                      </span>
                      {health && (
                        <>
                          <span className={`${healthMarks[health].dot} ct-entry-end`} aria-hidden="true" />
                          <span className="visually-hidden">{healthMarks[health].word}</span>
                        </>
                      )}
                    </>,
                    current === `pin:${pin.id}`,
                    close,
                  );
                })}
              </ul>
            ),
        },
      ];
    }

    if (group.title) {
      return [
        {
          title: group.title,
          on: group.items.some((item) => item.route.id === current),
          entries: (close) => (
            <ul className="ct-drop-list">
              {group.items.map((item) => {
                const kind = kindCounts[item.route.id];
                const total = kind && things ? things[kind] : null;

                return entry(
                  item.route.id,
                  item.route.path,
                  iconOf(item),
                  <>
                    <span>{item.label}</span>
                    {total !== null && <span className="ct-entry-end ct-entry-count">{total}</span>}
                  </>,
                  current === item.route.id,
                  close,
                );
              })}
              {group.all && (
                <li>
                  <Link
                    className="ct-entry ct-entry-all"
                    to={carryTime(group.all.path, params)}
                    state={fromMenu}
                    onClick={close}
                  >
                    {things ? `All ${countAll(things)}` : "All"}
                  </Link>
                </li>
              )}
            </ul>
          ),
        },
      ];
    }

    // An entry without a heading is a drop-down of its own, holding its section (Explore, Settings); the home is the
    // City link before them.
    return group.items
      .filter((item) => item.route.id !== "home")
      .map((item) => ({
        title: item.label,
        on: current === item.route.id,
        entries: (close: () => void) => (
          <ul className="ct-drop-list">
            {(item.section.length > 0 ? item.section : [item.route]).map((route) =>
              entry(
                route.id,
                route.path,
                <ConsoleIcon name={consoleIcons[route.id] ?? "overview"} className="ct-entry-icon" />,
                <span>{route.title}</span>,
                current === item.route.id && isUnder(pathname, route.path),
                close,
              ),
            )}
          </ul>
        ),
      }));
  });

  return (
    <nav className="ct-menu" aria-label="Main">
      <NavLink to={carryTime("/", params)} state={fromMenu} end className="ct-menu-home">
        <ConsoleIcon name="city" size={16} />
        City
        {open && <AlertBadges counts={open} spoken={`, ${open.words}`} />}
      </NavLink>
      {menus.map((menu, index) => (
        <ConsoleMenu
          key={menu.title}
          wrapClass={menu.on ? "ct-group on" : "ct-group"}
          buttonClass="ct-menu-button"
          menuClass="ct-drop"
          menuLabel={menu.title}
          button={
            <>
              {menu.title}
              <ConsoleIcon name="chevron" size={12} className="ct-caret" />
            </>
          }
        >
          {(close) => (
            <>
              {menu.entries(close)}
              {index === menus.length - 1 && (
                <p className="ct-drop-foot">
                  <span className={answering ? "cn-dot ok" : "cn-dot bad"} aria-hidden="true" />
                  {answering ? "Connected" : "Veyra is not answering"}
                  {version && (
                    <button
                      type="button"
                      className={newer ? "cn-version newer" : "cn-version"}
                      aria-label={`Veyra ${version}: what's new${newer ? ", a newer version is ready" : ""}`}
                      onClick={() => {
                        close();
                        onNotes();
                      }}
                    >
                      Veyra {version}
                    </button>
                  )}
                </p>
              )}
            </>
          )}
        </ConsoleMenu>
      ))}
    </nav>
  );
}

/** Props for {@link AlertBadges}. */
interface AlertBadgesProps {
  /** The open alerts, at least one. */
  counts: AlertCounts;
  /** What a screen reader hears in place of the numbers. */
  spoken: string;
}

/**
 * The open critical alerts and warnings as Console's red and amber counts, beside the City.
 *
 * @param props - The counts and their words.
 */
function AlertBadges({ counts, spoken }: AlertBadgesProps) {
  return (
    <span className="cn-counts">
      {counts.critical > 0 && (
        <em className="cn-count critical" aria-hidden="true">
          {counts.critical}
        </em>
      )}
      {counts.warning > 0 && (
        <em className="cn-count warning" aria-hidden="true">
          {counts.warning}
        </em>
      )}
      <span className="visually-hidden">{spoken}</span>
    </span>
  );
}
