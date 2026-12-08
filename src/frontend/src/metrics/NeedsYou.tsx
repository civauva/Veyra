import { Link } from "react-router";

import type { AlertListItem, BlockKind } from "../api/types";
import { formatDuration } from "../alerts/alertFormat";
import { LevelMark } from "../alerts/LevelMark";
import { titleOnScreen } from "../alerts/ruleWords";
import { HelpTip } from "../ui/HelpTip";
import { allTabs } from "./database/tabs";
import { allDismissed, useDismissedAlerts } from "./dismissedAlerts";
import "./needsYou.css";

/** How many alerts the panel lists; the rest are a link away, on the Alerts screen. */
const shownAlerts = 6;

/** Props for {@link NeedsYou}. */
export interface NeedsYouProps {
  /** Whether the page is about a host, a service, or a database server. */
  kind: BlockKind;
  /** Its block name; for a database server, its engine and server. */
  name: string;
  /** Its open alerts, the worst and then the oldest first, as the server sends them. */
  alerts: AlertListItem[];
  /** The open area of the page, such as `routes`; on `now` the panel lists every open alert. */
  area: string;
  /** The open area's name, as the strip says it, such as `Routes`. */
  areaLabel: string;
}

/**
 * What needs you on a thing's page (VEY-201): the open alerts that the open area's count covers, at the top of the
 * content under the header, so an area that says 3 shows those 3. Each is one row (VEY-218): its level mark, what it
 * is, how bad and for how long, and the whole row leads to what it means and how to fix it. Now lists every open alert. Nothing is drawn when none is open, or once hidden,
 * until an alert opens that was not open then.
 *
 * @param props - The thing, its open alerts, and the open area.
 * @returns The panel, or nothing.
 */
export function NeedsYou({ kind, name, alerts, area, areaLabel }: NeedsYouProps) {
  const [dismissed, dismiss] = useDismissedAlerts(`${kind}:${name}`);
  // The server says which area each alert belongs to, as the strip counts them; the browser maps nothing.
  const shown = area === "now" ? alerts : alerts.filter((alert) => alert.pageArea === area);

  const first = shown[0];

  if (!first || allDismissed(alerts, dismissed)) {
    return null;
  }

  const list = `/alerts?state=open&q=${encodeURIComponent(name)}`;
  const rest = shown.length - shownAlerts;
  const title = `${shown.length} ${shown.length === 1 ? "needs" : "need"} you${area === "now" ? "" : ` in ${areaLabel}`}`;

  return (
    <section className="thing-needs-you" aria-labelledby="needs-you-title">
      <div className="needs-you-head">
        <h2 id="needs-you-title">{title}</h2>
        <HelpTip label="what needs you">
          {area === "now"
            ? "Every alert open on it now, the worst and then the oldest first."
            : `The open alerts about ${areaLabel}, the ones its count on the strip covers, the worst first.`}{" "}
          Each leads to what it means and how to fix it. Hiding the panel keeps it hidden until an alert opens that was
          not open then.
        </HelpTip>
        <Link className="needs-you-all" to={list}>
          All alerts
        </Link>
        <button
          type="button"
          className="needs-you-close"
          aria-label="Hide what needs you"
          title="Hide what needs you"
          onClick={() => dismiss(alerts)}
        >
          <span aria-hidden="true">×</span>
        </button>
      </div>
      <ol className="needs-you-list">
        {shown.slice(0, shownAlerts).map((alert) => {
          const meta = `${alert.severity} · ${kind === "database" ? `${databaseArea(alert)} · ` : ""}open ${formatDuration(
            Date.parse(alert.updatedAt) - Date.parse(alert.openedAt),
          )}`;

          return (
            <li key={alert.id} className="needs-you-item">
              <Link
                className="needs-you-row"
                to={`/alerts/${encodeURIComponent(alert.id)}`}
                aria-label={`What it means and how to fix it: ${titleOnScreen(alert)}, ${meta}`}
              >
                <LevelMark level={alert.severity} />
                <span className="needs-you-text">
                  <b className="needs-you-name">{titleOnScreen(alert)}</b>
                  <span className="needs-you-meta">{meta}</span>
                </span>
                <span className="needs-you-fix">
                  How to fix<span aria-hidden="true"> ›</span>
                </span>
              </Link>
            </li>
          );
        })}
      </ol>
      {rest > 0 && (
        <Link to={list} className="needs-you-more">
          {rest} more
        </Link>
      )}
    </section>
  );
}

/** The name of the server tab a database alert belongs to, such as `Databases`, which the server tells (VEY-68). */
function databaseArea(alert: AlertListItem): string {
  const area = alert.area ?? "server";

  return allTabs.find((tab) => tab.id === area)?.label ?? "Server";
}
