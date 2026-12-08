import { useId, useState } from "react";

import type { Team, UserSummary } from "../api/types";
import { HelpTip } from "../ui/HelpTip";
import { AccessIcon } from "./AccessIcon";
import { teamsOf } from "./accessWords";
import { Avatar } from "./Avatar";

/** Props for {@link TeamMembers}. */
export interface TeamMembersProps {
  /** The team as edited. */
  draft: Team;
  /** The team as saved, to mark new members; null for a new team. */
  saved: Team | null;
  /** Every team, to say which others a member is in. */
  teams: Team[];
  /** Everyone, for names and the picker. */
  people: UserSummary[];
  /** Whether only reading. */
  readOnly: boolean;
  /**
   * Adds a person by hand.
   *
   * @param userId - The person.
   */
  onAdd(userId: string): void;
  /**
   * Takes a person out.
   *
   * @param userId - The person.
   */
  onRemove(userId: string): void;
  /**
   * Sets the single sign-on group the team follows, or null for none.
   *
   * @param group - The group.
   */
  onGroup(group: string | null): void;
}

/**
 * The team editor's members (approved mockup 2): each member with their role and other teams, whether their single
 * sign-on group put them in or an Admin added them, new ones marked, and the way to add or remove people. Below them,
 * in the Advanced view, the single sign-on group the team follows (ADR 0047).
 *
 * @param props - The team as edited and as saved, the teams, the people, whether only reading, and the changes.
 * @returns The card.
 */
export function TeamMembers({ draft, saved, teams, people, readOnly, onAdd, onRemove, onGroup }: TeamMembersProps) {
  const titleId = useId();
  const groupId = useId();
  const [picking, setPicking] = useState(false);
  const [find, setFind] = useState("");
  const [groupText, setGroupText] = useState(draft.singleSignOnGroup ?? "");
  const byId = new Map(people.map((person) => [person.id, person]));
  const members = new Set(draft.members.map((member) => member.userId));
  const needle = find.trim().toLowerCase();
  const candidates = people
    .filter((person) => !members.has(person.id) && !person.disabled)
    .filter((person) => !needle || `${person.displayName} ${person.email}`.toLowerCase().includes(needle))
    .slice(0, 8);
  const following = draft.singleSignOnGroup !== null;

  return (
    <section className="acc-card acc-members" aria-labelledby={titleId} data-assistant-part="members">
      <header className="acc-card-head">
        <h2 id={titleId}>
          Members{" "}
          <small>
            {draft.members.length} {draft.members.length === 1 ? "person" : "people"}
          </small>
        </h2>
        <HelpTip label="Members">
          Who gets what this team allows. A single sign-on group puts people in and takes them out at each sign-in;
          people added by hand stay until an Admin removes them. Someone in several teams gets the most any of them
          allows.
        </HelpTip>
        {!readOnly && (
          <button
            type="button"
            className="acc-link"
            aria-expanded={picking}
            onClick={() => {
              setPicking((now) => !now);
              setFind("");
            }}
          >
            <AccessIcon name="plus" size={16} />
            Add people
          </button>
        )}
      </header>

      {picking && (
        <div className="acc-picker">
          <input
            type="search"
            aria-label="Find a person to add"
            placeholder="Find by name or email"
            value={find}
            autoFocus
            onChange={(event) => setFind(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                setPicking(false);
              }
            }}
          />
          {candidates.length === 0 ? (
            <p className="acc-hint">Nobody else matches.</p>
          ) : (
            <ul aria-label="People to add">
              {candidates.map((person) => (
                <li key={person.id}>
                  <button type="button" onClick={() => onAdd(person.id)}>
                    <Avatar id={person.id} name={person.displayName} size="small" />
                    <span>
                      <b>{person.displayName}</b>
                      <small>
                        {person.role} · {person.email}
                      </small>
                    </span>
                    <AccessIcon name="plus" size={15} />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {draft.members.length === 0 ? (
        <p className="acc-hint">Nobody yet. {readOnly ? "" : "Add people, or let a single sign-on group fill it."}</p>
      ) : (
        <ul className="acc-member-list" aria-label="Members">
          {draft.members.map((member) => {
            const person = byId.get(member.userId);
            const name = person?.displayName ?? member.userId;
            const others = teamsOf(member.userId, teams)
              .filter((team) => team.id !== draft.id)
              .map((team) => team.name);
            const isNew = saved !== null && !saved.members.some((one) => one.userId === member.userId);

            return (
              <li key={member.userId}>
                <Avatar id={member.userId} name={name} size="small" />
                <span className="acc-member-name">
                  <b>{name}</b>
                  <small>
                    {person?.role ?? "Unknown"}
                    {others.length > 0 ? ` · also in ${others.join(", ")}` : ""}
                    {!member.fromGroup && !isNew ? " · added by hand" : ""}
                  </small>
                </span>
                {isNew ? (
                  <span className="acc-tag new">new</span>
                ) : member.fromGroup ? (
                  <span className="acc-tag group advanced-only">from group</span>
                ) : null}
                {!readOnly && (
                  <button
                    type="button"
                    className="acc-icon-button"
                    aria-label={`Remove ${name}`}
                    onClick={() => onRemove(member.userId)}
                  >
                    <AccessIcon name="close" size={14} />
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}

      <div className="acc-group-row advanced-only">
        <span className="acc-switch-icon">
          <AccessIcon name="link" size={17} />
        </span>
        <span className="acc-group-text">
          <b id={groupId}>Single sign-on group</b>
          <span className="acc-group-field">
            <input
              aria-label="Group name"
              value={groupText}
              maxLength={200}
              placeholder="Group ID or name"
              disabled={readOnly || !following}
              onChange={(event) => {
                setGroupText(event.target.value);
                onGroup(event.target.value);
              }}
            />
            <small>{following ? "members follow the provider" : "members are managed in Veyra"}</small>
          </span>
        </span>
        <button
          type="button"
          role="switch"
          className="switch"
          aria-checked={following}
          aria-labelledby={groupId}
          disabled={readOnly}
          onClick={() => onGroup(following ? null : groupText)}
        />
      </div>
    </section>
  );
}
