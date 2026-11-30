import type { UserSummary } from "../api/types";
import { Avatar } from "./Avatar";
import { formatWhen } from "./userFormat";

/** Props for {@link PersonBadge}. */
interface PersonBadgeProps {
  /** The person. */
  person: UserSummary;
  /** The names of their teams (ADR 0047), or null before the teams arrive. */
  teams: string[] | null;
  /** Whether the person is the signed-in Admin. */
  isYou: boolean;
  /** Whether the person is open in the panel. */
  selected: boolean;
  /** The current time, for the lock and the last activity. */
  now: Date;
  /** Opens the person in the panel. */
  onSelect(): void;
}

/**
 * One person as a badge: a band in their role's colour, their avatar and name, and whether they use a second factor
 * and when they were last active, and their teams. A locked badge glows amber; a switched-off one is greyed; someone in
 * no team is marked, as they see nothing yet (ADR 0047).
 */
export function PersonBadge({ person, teams, isYou, selected, now, onSelect }: PersonBadgeProps) {
  // An Admin sees everything whatever their teams; anyone else in no team sees nothing yet.
  const lonely = teams !== null && teams.length === 0 && person.role !== "Admin" && !person.disabled;
  const locked = person.lockedUntil !== null && new Date(person.lockedUntil) > now;
  const tag = isYou ? "You" : locked ? "Locked" : person.disabled ? "Off" : "";
  const classes = [
    "person-badge",
    `r-${person.role}`,
    locked ? "hot" : "",
    person.disabled ? "off" : "",
    selected ? "sel" : "",
  ];

  return (
    <button type="button" className={classes.filter(Boolean).join(" ")} aria-pressed={selected} onClick={onSelect}>
      <span className="badge-band">
        <span>{person.role}</span>
        <span>{tag}</span>
      </span>
      <Avatar id={person.id} name={person.displayName} state={person.disabled ? "off" : locked ? "locked" : "active"} />
      <b>{person.displayName}</b>
      <small>{person.email}</small>
      {teams !== null && (
        <span className="badge-teams">
          {lonely ? (
            <span className="badge-no-team">No team · sees nothing</span>
          ) : (
            teams.map((team) => <span key={team}>{team}</span>)
          )}
        </span>
      )}
      <span className="badge-chips">
        <span className={person.secondFactorSince ? "on" : person.disabled ? undefined : "miss"}>
          {person.secondFactorSince ? "2FA" : "No 2FA"}
        </span>
        <span>{formatWhen(person.lastActiveAt ?? person.lastSignInAt, now)}</span>
      </span>
    </button>
  );
}
