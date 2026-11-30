import { Link } from "react-router";

import { HelpTip } from "../ui/HelpTip";
import { AccessIcon } from "./AccessIcon";
import { Avatar } from "./Avatar";
import { useTeamChanges } from "./useAccessData";
import { formatWhen } from "./userFormat";

/** Props for {@link RecentChanges}. */
export interface RecentChangesProps {
  /** Whether the person may read the audit trail; without it the panel is left out. */
  mayRead: boolean;
  /** Only the changes to one team, by its name; every team's when left out. */
  team?: string;
  /** An extra class, for the screen's grid. */
  className?: string;
}

/**
 * The newest changes to teams, from the audit trail (ADR 0041, ADR 0047): who did what and when, with the way to the
 * whole trail. Left out for people who may not read the trail, and while it has nothing to show.
 *
 * @param props - Whether the person may read the trail, the team, and a class.
 * @returns The panel, or nothing.
 */
export function RecentChanges({ mayRead, team, className }: RecentChangesProps) {
  const records = useTeamChanges(mayRead, team ?? null);
  const now = new Date();

  if (!records || records.length === 0) {
    return null;
  }

  return (
    <section
      className={className ? `acc-card acc-recent ${className}` : "acc-card acc-recent"}
      aria-label="Recent changes"
    >
      <header className="acc-card-head">
        <h2>
          Recent changes <small>from the audit trail</small>
        </h2>
        <HelpTip label="Recent changes">
          Every change to a team, its members, or its rules is written to the audit trail, which nobody can alter
          afterwards. These are the newest; the audit trail keeps them all.
        </HelpTip>
        <Link className="acc-link" to="/audit">
          Audit trail
          <AccessIcon name="chevron" size={14} />
        </Link>
      </header>
      <ul className="acc-recent-list">
        {records.map((record) => (
          <li key={record.sequence}>
            <Avatar id={record.actor ?? "veyra"} name={record.actor ?? "Veyra"} size="small" />
            <span className="acc-recent-text">{record.body}</span>
            <time dateTime={record.time}>{formatWhen(record.time, now)}</time>
          </li>
        ))}
      </ul>
    </section>
  );
}
