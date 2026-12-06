import { Link, useLocation, useSearchParams } from "react-router";

import type { Session } from "../../api/types";
import { navFor, type NavGroup } from "../../app/look";
import { carryTime } from "../../time/carryTime";
import { isUnder } from "./menuParts";

/** Props for {@link SectionTabs}. */
interface SectionTabsProps {
  /** The signed-in person: the tabs are the screens they may open. */
  session: Session;
  /** The look's menu, whose entries hold the sections. */
  nav: NavGroup[];
}

/**
 * The tabs of the menu entry whose section holds the open screen (ADR 0058): Explore's Logs, Traces, and Metrics;
 * Settings' screens; and the lists outside the menu, Incidents, Alerts, and Issues, with the Overview first to lead
 * back. Explore draws its own tabs, with their counts. The open screen's tab is marked, and every tab keeps the time range. A screen outside every section has none.
 *
 * @param props - The person and the look's menu.
 */
export function SectionTabs({ session, nav }: SectionTabsProps) {
  const { pathname } = useLocation();
  const [params] = useSearchParams();
  const item = navFor({ nav }, session)
    .flatMap((group) => group.items)
    .find((one) => one.section.some((route) => !route.path.includes(":") && isUnder(pathname, route.path)));

  // Explore draws its tabs itself, with their counts.
  if (!item || item.ownTabs) {
    return null;
  }

  // An entry whose own screen is not in its section, as the Overview, leads back to it as the first tab.
  const leads = !item.section.some((route) => route.id === item.route.id);
  const tabs = leads ? [item.route, ...item.section] : item.section;
  const open = tabs.reduce<string | null>(
    (best, route) =>
      !route.path.includes(":") && isUnder(pathname, route.path) && route.path.length > (best?.length ?? -1)
        ? route.path
        : best,
    null,
  );

  return (
    <nav className="cn-section-tabs" aria-label={item.label}>
      {tabs.map((route) => (
        <Link
          key={route.id}
          to={carryTime(route.path, params)}
          className={route.path === open ? "cn-section-tab on" : "cn-section-tab"}
          aria-current={route.path === open ? "page" : undefined}
        >
          {leads && route.id === item.route.id ? item.label : route.title}
        </Link>
      ))}
    </nav>
  );
}
