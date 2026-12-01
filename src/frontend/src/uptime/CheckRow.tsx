import { Link } from "react-router";

import type { UptimeCheck } from "../api/types";
import { carryTime } from "../time/carryTime";
import {
  certificateWords,
  checkPath,
  kindLabels,
  msWords,
  sinceWords,
  stateLabels,
  stateTones,
  targetWords,
  uptimeWords,
} from "./uptimeWords";
import "./uptime.css";

/** Props for {@link CheckRow}. */
export interface CheckRowProps {
  /** The check. */
  check: UptimeCheck;
  /** The address's parameters, whose time range the link keeps. */
  params: URLSearchParams;
  /**
   * Whether to say what the check watches. The Uptime list says it; a service's or host's own page leaves it out, as
   * the page is what it watches.
   */
  showWatches?: boolean;
}

/**
 * One uptime check as a row: its state, name, what it checks and watches, since when, its uptime, and its last
 * response time. The whole row opens the check's page, keeping the time range. The Uptime list and the pages of the
 * services and hosts the checks watch share it, so a check reads the same in each (VEY-150).
 *
 * @param props - The check, the address's parameters, and whether to say what it watches.
 * @returns The row.
 */
export function CheckRow({ check, params, showWatches = true }: CheckRowProps) {
  const certificate = certificateWords(check.certificateExpiresAt);

  return (
    <li className={`up-row ${stateTones[check.state]}`}>
      <Link to={carryTime(checkPath(check.id), params)} className="up-row-link">
        <span className={`up-pill ${stateTones[check.state]}`}>{stateLabels[check.state]}</span>
        <span className="up-row-name">
          <strong>{check.name}</strong>
          <small>
            {kindLabels[check.kind]} · {targetWords(check)}
            {showWatches && check.watches && check.kind !== "windows-service" && ` · watches ${check.watches.name}`}
            <span className="advanced-only"> · {check.environment}</span>
          </small>
        </span>
        <span className="up-row-since">
          {sinceWords(check)}
          {check.state === "down" && check.lastDetail && <small>{check.lastDetail}</small>}
        </span>
        <span className="up-row-figure">
          <small>Uptime</small>
          {uptimeWords(check.uptime)}
        </span>
        <span className="up-row-figure">
          <small>Response</small>
          {msWords(check.lastMs)}
        </span>
        {certificate && (
          <span className={`up-row-figure advanced-only ${certificate.tone}`}>
            <small>Certificate</small>
            {certificate.text}
          </span>
        )}
      </Link>
    </li>
  );
}
