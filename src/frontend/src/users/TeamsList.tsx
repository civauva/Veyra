import { useState } from "react";
import { Link, useNavigate } from "react-router";

import type { Team, TopologySystem, UserSummary } from "../api/types";
import { HelpTip } from "../ui/HelpTip";
import { enforced } from "./accessCoverage";
import { AccessIcon } from "./AccessIcon";
import { ScopeChips, SensitiveIcons } from "./AccessParts";
import { areaSummary, teamsOf } from "./accessWords";
import { Avatar } from "./Avatar";
import { ChangeTeamsDialog } from "./ChangeTeamsDialog";
import { RecentChanges } from "./RecentChanges";
import { formatWhen } from "./userFormat";

/** Props for {@link TeamsList}. */
export interface TeamsListProps {
  /** Every team, Everyone first. */
  teams: Team[];
  /** Everyone, for the members' names and the people in no team. */
  people: UserSummary[];
  /** The topology catalog's systems, for the names in the scope chips. */
  systems: TopologySystem[];
  /** Whether the signed-in person is an Admin, who puts people in teams. */
  admin: boolean;
  /** Whether they may read the audit trail, for the recent changes. */
  mayReadAudit: boolean;
  /** Whether they may open Settings, for the way to the single sign-on settings. */
  mayOpenSettings: boolean;
  /** Called after someone was put in a team, so the lists refresh. */
  onChanged(): void;
}

/**
 * The Teams tab of Users & teams (VEY-134, approved mockup 1): a row per team with its members, scope, areas, sensitive
 * data, and single sign-on group, the legend of the pictures, a warning per person in no team, and the recent changes
 * from the audit trail; beside them how access works and the teams that follow single sign-on groups. Simple keeps the
 * names, members, and areas; Advanced adds the rest. The sensitive data and the blocks of the scope show while the
 * server enforces them ({@link enforced}).
 *
 * @param props - The teams, the people, the systems, and what the signed-in person may do.
 * @returns The tab's content.
 */
export function TeamsList({ teams, people, systems, admin, mayReadAudit, mayOpenSettings, onChanged }: TeamsListProps) {
  const navigate = useNavigate();
  const [adding, setAdding] = useState<UserSummary | null>(null);
  const now = new Date();
  const byId = new Map(people.map((person) => [person.id, person]));
  const lonely = people.filter(
    (person) => !person.disabled && person.role !== "Admin" && teamsOf(person.id, teams).length === 0,
  );
  const following = teams.filter((team) => team.singleSignOnGroup !== null).length;

  return (
    <div className="acc-teams-layout">
      <div className="acc-teams-main">
        <section className="acc-card acc-table-card" aria-label="Teams" data-assistant-part="teams">
          <table className="acc-teams">
            <thead>
              <tr>
                <th scope="col">Team</th>
                <th scope="col">Members</th>
                <th scope="col" className="advanced-only">
                  Scope
                </th>
                <th scope="col">Areas</th>
                {enforced.sensitiveData && (
                  <th scope="col" className="advanced-only">
                    Sensitive
                  </th>
                )}
                <th scope="col" className="advanced-only">
                  Single sign-on
                </th>
                <th scope="col" className="acc-open-cell">
                  <span className="visually-hidden">Open</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {teams.map((team) => {
                const summary = areaSummary(team);
                const members = team.members.map((member) => byId.get(member.userId)).filter(Boolean) as UserSummary[];
                const path = `/users/teams/${encodeURIComponent(team.id)}`;

                return (
                  <tr key={team.id} onClick={() => void navigate(path)}>
                    <th scope="row" className="acc-team-cell">
                      <Link to={path} onClick={(event) => event.stopPropagation()}>
                        {team.name}
                      </Link>
                      <small>
                        {team.builtIn && <span className="acc-built-in">Built-in</span>}
                        {team.description ?? (team.builtIn ? "" : "No description")}
                      </small>
                    </th>
                    <td data-label="Members">
                      <span className="acc-faces" aria-hidden="true">
                        {members.slice(0, 3).map((person) => (
                          <Avatar key={person.id} id={person.id} name={person.displayName} size="small" />
                        ))}
                        {members.length > 3 && <span className="acc-face-more">+{members.length - 3}</span>}
                      </span>
                      <small>
                        {team.members.length} {team.members.length === 1 ? "person" : "people"}
                      </small>
                    </td>
                    <td data-label="Scope" className="advanced-only">
                      <ScopeChips environments={team.environments} blocks={team.blocks} systems={systems} limit={1} />
                    </td>
                    <td data-label="Areas" className="acc-areas-cell">
                      <b>{summary.head}</b>
                      <small>{summary.tail}</small>
                    </td>
                    {enforced.sensitiveData && (
                      <td data-label="Sensitive" className="advanced-only">
                        <SensitiveIcons team={team} />
                      </td>
                    )}
                    <td data-label="Single sign-on" className="advanced-only acc-sso-cell">
                      {team.singleSignOnGroup ? (
                        <>
                          <span className="acc-group">{team.singleSignOnGroup}</span>
                          <small>
                            <AccessIcon name="link" size={12} /> follows the group
                          </small>
                        </>
                      ) : (
                        <>
                          <span className="acc-dash" aria-hidden="true">
                            —
                          </span>
                          <small>managed in Veyra</small>
                        </>
                      )}
                    </td>
                    <td className="acc-open-cell" aria-hidden="true">
                      <AccessIcon name="chevron" size={16} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>

        {enforced.sensitiveData && (
          <p className="acc-legend advanced-only">
            <span>
              <AccessIcon name="sql" size={15} /> SQL statement text
            </span>
            <span>
              <AccessIcon name="body" size={15} /> log message bodies
            </span>
            <span>
              <AccessIcon name="tag" size={15} /> request details
            </span>
            <span className="acc-legend-off">
              <span className="acc-sens off">
                <AccessIcon name="tag" size={15} />
              </span>
              struck through: hidden for that team
            </span>
          </p>
        )}

        {lonely.length > 0 && (
          <ul className="acc-lonely" aria-label="People in no team">
            {lonely.map((person) => (
              <li key={person.id}>
                <AccessIcon name="warn" size={18} className="acc-lonely-icon" />
                <Avatar id={person.id} name={person.displayName} size="small" />
                <span className="acc-lonely-text">
                  <b>{person.displayName} has no team</b>
                  <span>
                    {" "}
                    — sees nothing yet ·{" "}
                    {person.lastSignInAt
                      ? `last signed in ${formatWhen(person.lastSignInAt, now).toLowerCase()}`
                      : "never signed in"}
                  </span>
                </span>
                {admin && (
                  <button type="button" className="button acc-warn-button" onClick={() => setAdding(person)}>
                    Add to a team
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}

        <RecentChanges mayRead={mayReadAudit} className="advanced-only" />
      </div>

      <aside className="acc-teams-side">
        <section className="acc-card acc-how" aria-labelledby="acc-how-title">
          <header className="acc-card-head">
            <h2 id="acc-how-title">How access works</h2>
            <HelpTip label="How access works">
              {enforced.sensitiveData
                ? "A team names what its members see (its scope), which screens they open (its areas), and whether they see sensitive data. Someone in two teams gets what either allows. Their role still caps it: a Viewer only reads, whatever the team says."
                : "A team names the environments its members see (its scope) and the screens they open (its areas). Someone in two teams gets what either allows. Their role still caps it: a Viewer only reads, whatever the team says."}
            </HelpTip>
          </header>
          <ul>
            <li>
              <span className="acc-how-icon">
                <AccessIcon name="layers" size={18} />
              </span>
              <span>
                <b>Teams add up</b>A person gets the most any of their teams allows.
              </span>
            </li>
            <li className="advanced-only">
              <span className="acc-how-icon">
                <AccessIcon name="target" size={18} />
              </span>
              <span>
                <b>Scope and areas</b>
                {enforced.blocks
                  ? "Scope picks the systems and blocks; areas pick the screens."
                  : "Scope picks the environments; areas pick the screens."}
              </span>
            </li>
            <li>
              <span className="acc-how-icon">
                <AccessIcon name="shield" size={18} />
              </span>
              <span>
                <b>On the server, audited</b>Anything outside the scope never leaves the server. Every change is in the
                audit trail.
              </span>
            </li>
          </ul>
          <p className="acc-how-foot">
            <AccessIcon name="person" size={15} /> Admins always see everything.
          </p>
        </section>

        <section className="acc-card acc-sso advanced-only" aria-labelledby="acc-sso-title">
          <header className="acc-card-head">
            <h2 id="acc-sso-title">
              <AccessIcon name="link" size={16} /> Single sign-on groups
            </h2>
            <HelpTip label="Single sign-on groups">
              A team can follow a group your identity provider sends at sign-in. Each time someone signs in through it,
              Veyra puts them in the teams of their groups and takes them out of the others. People added by hand stay
              until an Admin removes them.
            </HelpTip>
          </header>
          <p>
            {following === 0
              ? "No team follows a single sign-on group; Admins add people by hand."
              : `${following} ${following === 1 ? "team follows a group" : "teams follow groups"}. Their members change at each sign-in, not by hand here.`}
          </p>
          {mayOpenSettings && (
            <Link className="acc-link" to="/settings?section=Security">
              Single sign-on settings
              <AccessIcon name="chevron" size={14} />
            </Link>
          )}
        </section>
      </aside>

      {adding && (
        <ChangeTeamsDialog
          person={adding}
          teams={teams}
          onClose={() => setAdding(null)}
          onSaved={() => {
            setAdding(null);
            onChanged();
          }}
        />
      )}
    </div>
  );
}
