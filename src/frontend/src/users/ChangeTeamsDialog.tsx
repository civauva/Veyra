import { useEffect, useId, useState } from "react";

import { api } from "../api/client";
import type { Team } from "../api/types";
import { AccessIcon } from "./AccessIcon";
import { areaSummary, firstName } from "./accessWords";
import { Avatar } from "./Avatar";
import { closeOnEscape } from "./ResetPasswordDialog";

/** Props for {@link ChangeTeamsDialog}. */
export interface ChangeTeamsDialogProps {
  /** The person: their ID and name. */
  person: { id: string; displayName: string; email: string };
  /** Every team. */
  teams: Team[];
  /** Called after the change is saved. */
  onSaved(): void;
  /** Called when the Admin backs out. */
  onClose(): void;
}

/**
 * Puts a person in exactly the teams an Admin ticks (ADR 0047), with each team's areas in a few words beside it. A
 * person in no team sees nothing, which the dialog says before it is saved.
 *
 * @param props - The person, the teams, and what to do after.
 * @returns The dialog.
 */
export function ChangeTeamsDialog({ person, teams, onSaved, onClose }: ChangeTeamsDialogProps) {
  const titleId = useId();
  const first = firstName(person.displayName);
  const [chosen, setChosen] = useState<string[]>(() =>
    teams.filter((team) => team.members.some((member) => member.userId === person.id)).map((team) => team.id),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => closeOnEscape(onClose), [onClose]);

  async function save() {
    setBusy(true);
    setError(null);

    try {
      await api.setUserTeams(person.id, chosen);
      onSaved();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
      setBusy(false);
    }
  }

  return (
    <>
      <div className="people-shade" aria-hidden="true" onClick={onClose} />
      <div className="people-dialog" role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <div className="dialog-who">
          <Avatar id={person.id} name={person.displayName} />
          <div>
            <h2 id={titleId}>{first}&apos;s teams</h2>
            <small>{person.email}</small>
          </div>
        </div>
        <fieldset className="acc-pick">
          <legend className="visually-hidden">Teams</legend>
          {teams.map((team) => {
            const summary = areaSummary(team);

            return (
              <label key={team.id} className={chosen.includes(team.id) ? "on" : undefined}>
                <input
                  type="checkbox"
                  checked={chosen.includes(team.id)}
                  onChange={(event) =>
                    setChosen((now) =>
                      event.target.checked ? [...now, team.id] : now.filter((one) => one !== team.id),
                    )
                  }
                />
                <span>
                  <b>{team.name}</b>
                  <small>
                    {summary.head} · {summary.tail}
                  </small>
                </span>
              </label>
            );
          })}
        </fieldset>
        {chosen.length === 0 && (
          <p className="acc-hint warn">
            <AccessIcon name="warn" size={14} />
            No team: {first} sees nothing until added to one.
          </p>
        )}
        <p className="acc-hint">Teams add up: {first} gets the most any of them allows. The change is audited.</p>
        {error && (
          <p className="people-error" role="alert">
            {error}
          </p>
        )}
        <div className="people-foot">
          <button type="button" className="button quiet" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="button primary" disabled={busy} onClick={() => void save()}>
            Save teams
          </button>
        </div>
      </div>
    </>
  );
}
