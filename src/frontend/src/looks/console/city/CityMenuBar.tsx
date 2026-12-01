import { Link, NavLink, matchPath, useLocation, useSearchParams } from "react-router";

import type { Session } from "../../../api/types";
import type { AlertCounts } from "../../../app/alertCounts";
import { navFor, type NavItem } from "../../../app/look";
import { carryTime } from "../../../time/carryTime";
import { ConsoleIcon } from "../ConsoleIcon";
import { ConsoleMenu } from "../ConsoleMenu";
import { consoleIcons } from "../ConsoleSidebar";
import { consoleOwners } from "../nav";
import { cityNav } from "./nav";

/** Props for {@link CityMenuBar}. */
interface CityMenuBarProps {
  /** The signed-in person: the menu shows the screens their teams open. */
  session: Session;
  /** The open alerts, counted beside Alerts. */
  counts: AlertCounts | null;
  /** Whether Veyra answers, for the note at the foot of Manage. */
  answering: boolean;
  /** Veyra's version, or null before it is known. */
  version: string | null;
  /** Whether a newer version is ready. */
  newer: boolean;
  /** Shows what is new in this version. */
  onNotes(): void;
}

/**
 * City's menu across the top bar (ADR 0053): the city first, then Observe, Resources, Respond, and Manage, each opening
 * its screens as a drop-down. The group holding the open screen is marked, and every entry keeps the time range
 * (ADR 0022). Manage ends with whether Veyra answers and its version.
 *
 * @param props - The person, the alert counts, and Veyra's state and version.
 */
export function CityMenuBar({ session, counts, answering, version, newer, onNotes }: CityMenuBarProps) {
  const groups = navFor({ nav: cityNav }, session);
  const [params] = useSearchParams();
  const { pathname } = useLocation();
  const owner = consoleOwners.find((one) => pathname.startsWith(one.prefix))?.route;

  // The open alerts' counts sit beside Alerts, and on the bar on the group holding it, so they show while it is closed.
  const open = counts && counts.warning + counts.caution > 0 ? counts : null;

  function current(item: NavItem): boolean {
    if (owner) {
      return owner === item.route.id;
    }

    return item.route.path !== "/" && matchPath({ path: item.route.path, end: false }, pathname) !== null;
  }

  return (
    <nav className="ct-menu" aria-label="Main">
      <NavLink to={carryTime("/", params)} end className="ct-menu-home">
        <ConsoleIcon name="city" size={16} />
        City
      </NavLink>
      {groups.map((group) => {
        const items = group.items.filter((item) => item.route.id !== "home");
        const here = items.some(current);
        const last = group === groups[groups.length - 1];
        const alerting = open && items.some((item) => item.route.id === "alerts") ? open : null;

        if (items.length === 0 || group.title === null) {
          return null;
        }

        return (
          <ConsoleMenu
            key={group.title}
            wrapClass={here ? "ct-group on" : "ct-group"}
            buttonClass="ct-menu-button"
            menuClass="ct-drop"
            menuLabel={group.title}
            button={
              <>
                {group.title}
                {alerting && <AlertBadges counts={alerting} spoken={`, ${alerting.words}`} />}
                <ConsoleIcon name="chevron" size={12} className="ct-caret" />
              </>
            }
          >
            {(close) => (
              <>
                <ul className="ct-drop-list">
                  {items.map((item) => {
                    const on = current(item);

                    return (
                      <li key={item.route.id}>
                        <Link
                          to={carryTime(item.route.path, params)}
                          className={on ? "ct-entry on" : "ct-entry"}
                          aria-current={on ? "page" : undefined}
                          onClick={close}
                        >
                          <ConsoleIcon name={consoleIcons[item.route.id] ?? "overview"} className="ct-entry-icon" />
                          <span>{item.label}</span>
                          {open && item.route.id === "alerts" && <AlertBadges counts={open} spoken={open.words} />}
                        </Link>
                      </li>
                    );
                  })}
                </ul>
                {last && (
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
        );
      })}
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
 * The open warnings and cautions as Console's red and amber counts, beside Alerts and on the group that holds it.
 *
 * @param props - The counts and their words.
 */
function AlertBadges({ counts, spoken }: AlertBadgesProps) {
  return (
    <span className="cn-counts">
      {counts.warning > 0 && (
        <em className="cn-count warning" aria-hidden="true">
          {counts.warning}
        </em>
      )}
      {counts.caution > 0 && (
        <em className="cn-count caution" aria-hidden="true">
          {counts.caution}
        </em>
      )}
      <span className="visually-hidden">{spoken}</span>
    </span>
  );
}
