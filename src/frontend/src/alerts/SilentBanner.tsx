import { Link } from "react-router";
import type { AlertListItem } from "../api/types";
import { formatClock } from "../logs/format";
import "./silentBanner.css";

/** Props for {@link SilentBanner}. */
interface SilentBannerProps {
  /** The open alerts of the server or host; null while they load. */
  alerts: AlertListItem[] | null;
}

/**
 * The band under a server's or host's head while it has stopped reporting (VEY-249): since when no figures arrived,
 * that the figures below are the last that did, and the way to its alert, which says why and how to fix it.
 *
 * @param props - The open alerts.
 * @returns The band, or nothing while it reports.
 */
export function SilentBanner({ alerts }: SilentBannerProps) {
  const silent = alerts?.find((alert) => alert.rule === "not-reporting" && alert.resolvedAt === null);

  if (!silent) {
    return null;
  }

  // The alert measures whole minutes without figures as of its last evaluation.
  const since = new Date(new Date(silent.updatedAt).getTime() - silent.value * 60_000).toISOString();

  return (
    <p className={`silent-banner ${silent.severity === "Critical" ? "bad" : "warn"}`} role="status">
      <strong>No figures since {formatClock(since)}</strong>
      <span>: the figures below are the last that arrived.</span>{" "}
      <Link to={`/alerts/${encodeURIComponent(silent.id)}`}>Why, and how to fix it</Link>
    </p>
  );
}
