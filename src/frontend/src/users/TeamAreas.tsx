import { useId } from "react";

import type { AccessAreaName, AreaLevelName, Team } from "../api/types";
import { areaNames } from "../session/access";
import { HelpTip } from "../ui/HelpTip";
import { AccessIcon } from "./AccessIcon";
import { areaCounts, areaLabels, isViewOnly, levelLabels, sensitiveKinds } from "./accessWords";

/** Props for {@link TeamAreas}. */
export interface TeamAreasProps {
  /** The team as edited. */
  draft: Team;
  /** The team as saved, for the "was" marks; null for a new team. */
  saved: Team | null;
  /** Whether only reading, for anyone but an Admin. */
  readOnly: boolean;
  /**
   * Sets an area's level.
   *
   * @param area - The area.
   * @param level - Its new level.
   */
  onLevel(area: AccessAreaName, level: AreaLevelName): void;
  /**
   * Keeps the members to the Simple view, or not.
   *
   * @param on - Whether to keep them to it.
   */
  onSimpleOnly(on: boolean): void;
}

/**
 * The team editor's areas (approved mockup 2): the fourteen areas, each None, View, or Edit, with a mark on those
 * changed since the last save. Topology, Data flow, Integrations, Settings, Users, and Audit trail offer None and View
 * only: only Admins change them (ADR 0047). Below them, whether the team keeps its members to the Simple view.
 *
 * @param props - The team as edited and as saved, whether only reading, and the changes.
 * @returns The card.
 */
export function TeamAreas({ draft, saved, readOnly, onLevel, onSimpleOnly }: TeamAreasProps) {
  const titleId = useId();
  const simpleId = useId();
  const { open, edit } = areaCounts(draft.areas);

  return (
    <section className="acc-card acc-areas" aria-labelledby={titleId} data-assistant-part="areas">
      <header className="acc-card-head">
        <h2 id={titleId}>
          Areas{" "}
          <small>
            {open} of {areaNames.length} · {edit} can edit
          </small>
        </h2>
        <HelpTip label="Areas">
          Which screens the team opens. View reads them; Edit also acknowledges, ignores, and changes what they hold. A
          member&apos;s role still caps it: a Viewer only reads. Topology, Data flow, Integrations, Settings, Users, and
          the Audit trail open to view at most, because only Admins change them.
        </HelpTip>
      </header>
      <ul className="acc-area-rows">
        {areaNames.map((area) => {
          const level = draft.areas[area] ?? "none";
          const before = saved ? (saved.areas[area] ?? "none") : level;
          const changed = before !== level;
          const levels: AreaLevelName[] = isViewOnly(area) ? ["none", "view"] : ["none", "view", "edit"];

          return (
            <li key={area} className={changed ? "changed" : undefined}>
              <span className="acc-area-name">
                {changed && <i className="acc-changed-dot" aria-hidden="true" />}
                <AccessIcon name={area} size={17} />
                <span>
                  {areaLabels[area]}
                  {changed && <em className="acc-was"> was {levelLabels[before]}</em>}
                  {isViewOnly(area) && <small className="acc-admin-note">only Admins change this</small>}
                </span>
              </span>
              <span className="acc-segments" role="radiogroup" aria-label={areaLabels[area]}>
                {levels.map((option) => (
                  <label key={option} className={level === option ? `on ${option}` : option}>
                    <input
                      type="radio"
                      name={`${titleId}-${area}`}
                      checked={level === option}
                      disabled={readOnly}
                      onChange={() => onLevel(area, option)}
                    />
                    {levelLabels[option]}
                  </label>
                ))}
              </span>
            </li>
          );
        })}
      </ul>
      <div className="acc-switch-row">
        <span className="acc-switch-icon">
          <AccessIcon name="eye" size={17} />
        </span>
        <span>
          <b id={simpleId}>Keep to the Simple view</b>
          <small id={`${simpleId}-what`}>
            Members whose every team says so see only the Simple view of each screen; Topology and Data flow stay closed
            to them.
          </small>
        </span>
        <button
          type="button"
          role="switch"
          className="switch"
          aria-checked={draft.simpleOnly}
          aria-labelledby={simpleId}
          aria-describedby={`${simpleId}-what`}
          disabled={readOnly}
          onClick={() => onSimpleOnly(!draft.simpleOnly)}
        />
      </div>
    </section>
  );
}

/** Props for {@link TeamSensitive}. */
export interface TeamSensitiveProps {
  /** The team as edited. */
  draft: Team;
  /** The team as saved, for the "was" marks; null for a new team. */
  saved: Team | null;
  /** Whether only reading. */
  readOnly: boolean;
  /**
   * Shows or hides a kind.
   *
   * @param key - The kind's switch.
   * @param on - Whether to show it.
   */
  onSwitch(key: "showSqlText" | "showLogBodies" | "showRequestDetails", on: boolean): void;
}

/**
 * The team editor's sensitive data (approved mockup 2): SQL statement text, log message bodies, and request details,
 * each a switch with what it covers. A kind is hidden on the server, before it leaves Veyra (ADR 0047).
 *
 * @param props - The team as edited and as saved, whether only reading, and the change.
 * @returns The card.
 */
export function TeamSensitive({ draft, saved, readOnly, onSwitch }: TeamSensitiveProps) {
  const titleId = useId();

  return (
    <section className="acc-card acc-sensitive advanced-only" aria-labelledby={titleId}>
      <header className="acc-card-head">
        <h2 id={titleId}>Sensitive data</h2>
        <HelpTip label="Sensitive data">
          Turn a kind off to hide it from this team. The server replaces it with &quot;hidden for your teams&quot;
          before the answer leaves Veyra, in exports and live streams too. Someone in two teams sees a kind when either
          shows it.
        </HelpTip>
      </header>
      <p className="acc-card-sub">Turn a kind off to hide it from this team.</p>
      <ul className="acc-switch-list">
        {sensitiveKinds.map((kind) => {
          const on = draft[kind.key];
          const changed = saved !== null && saved[kind.key] !== on;
          const labelId = `${titleId}-${kind.kind}`;

          return (
            <li key={kind.kind} className="acc-switch-row">
              <span className="acc-switch-icon">
                <AccessIcon name={kind.icon} size={17} />
              </span>
              <span>
                <b id={labelId}>
                  Show {kind.kind === "sql-text" ? "SQL statement text" : kind.label.toLowerCase()}
                  {changed && (
                    <em className="acc-was">
                      <i className="acc-changed-dot" aria-hidden="true" /> was {on ? "off" : "on"}
                    </em>
                  )}
                </b>
                <small id={`${labelId}-what`}>{kind.what}</small>
              </span>
              <button
                type="button"
                role="switch"
                className="switch"
                aria-checked={on}
                aria-labelledby={labelId}
                aria-describedby={`${labelId}-what`}
                disabled={readOnly}
                onClick={() => onSwitch(kind.key, !on)}
              />
            </li>
          );
        })}
      </ul>
    </section>
  );
}
