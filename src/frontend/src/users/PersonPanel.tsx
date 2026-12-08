import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router";

import { api } from "../api/client";
import type { Role, Team, UserDetail } from "../api/types";
import { HelpTip } from "../ui/HelpTip";
import { pulseOnce } from "../ui/useHashPulse";
import { AccessIcon } from "./AccessIcon";
import { TeamChip } from "./AccessParts";
import { firstName, teamsOf } from "./accessWords";
import { Avatar } from "./Avatar";
import { ChangeTeamsDialog } from "./ChangeTeamsDialog";
import { ResetPasswordDialog } from "./ResetPasswordDialog";
import { SignInDays, SignInList, SessionList } from "./SignInViews";
import { eventText, formatSince, formatWhen, outcomeText, roleReach, roles } from "./userFormat";

/** The tabs of the panel. */
export type PersonTab = "overview" | "signins" | "sessions" | "history";

/** Props for {@link PersonPanel}. */
interface PersonPanelProps {
  /** The person's ID. */
  id: string;
  /** Whether the person is the signed-in Admin, who cannot change their own role or switch themselves off here. */
  isYou: boolean;
  /** Whether the signed-in person is an Admin; anyone else whose teams open Users reads the panel only (ADR 0047). */
  admin: boolean;
  /** Every team, for the person's teams; null before they arrive. */
  teams: Team[] | null;
  /** Called after the person's teams changed, so the lists refresh. */
  onTeamsChanged(): void;
  /** The open tab. */
  tab: PersonTab;
  /** Opens a tab. */
  onTab(tab: PersonTab): void;
  /** Closes the panel. */
  onClose(): void;
  /** Called after any change, so the list can refresh. */
  onChanged(): void;
  /** The current time. */
  now: Date;
}

/**
 * One person in detail (ADR 0011): their role, their teams and the way to their effective access (ADR 0047),
 * password, second factor, and whether they can sign in; their sign-ins, open sessions, and the history of the account.
 * A side panel on wide screens, a sheet on smaller ones. Only Admins change anything here.
 */
export function PersonPanel({
  id,
  isYou,
  admin,
  teams,
  onTeamsChanged,
  tab,
  onTab,
  onClose,
  onChanged,
  now,
}: PersonPanelProps) {
  const titleId = useId();
  const [detail, setDetail] = useState<UserDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [resetting, setResetting] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [changingTeams, setChangingTeams] = useState(false);
  const signIns = useRef<HTMLDivElement>(null);

  // The parent keys the panel by person, so opening someone else starts from an empty panel.
  const load = useCallback(
    () =>
      api
        .user(id)
        .then((loaded) => {
          setDetail(loaded);
          setError(null);
        })
        .catch((failure: unknown) => setError(messageOf(failure))),
    [id],
  );

  useEffect(() => {
    void load();
  }, [load]);

  async function act(action: () => Promise<unknown>) {
    setError(null);

    try {
      await action();
      await load();
      onChanged();
    } catch (failure) {
      setError(messageOf(failure));
    }
  }

  if (!detail) {
    return (
      <aside className="person-panel" aria-busy="true">
        {error ? (
          <p className="people-error" role="alert">
            {error}
          </p>
        ) : (
          <p className="person-loading">Loading…</p>
        )}
      </aside>
    );
  }

  const person = detail.user;
  const locked = person.lockedUntil !== null && new Date(person.lockedUntil) > now;
  const lockedTime = person.lockedUntil ? formatWhen(person.lockedUntil, now).replace("Today ", "") : "";

  return (
    <section className={`person-panel r-${person.role}`} aria-labelledby={titleId} data-assistant-part="person">
      <button type="button" className="person-close" onClick={onClose}>
        <span aria-hidden="true">×</span>
        <span className="visually-hidden">Close</span>
      </button>
      <header className="person-top">
        <Avatar
          id={person.id}
          name={person.displayName}
          state={person.disabled ? "off" : locked ? "locked" : "active"}
          size="large"
        />
        <h2 id={titleId}>{person.displayName}</h2>
        <small>{person.email}</small>
        {locked && (
          <p className="person-banner">
            <b>Locked until {lockedTime}</b> after too many wrong attempts. A password reset lifts the lock.
          </p>
        )}
        {person.disabled && <p className="person-banner grey">Switched off. Cannot sign in; the history stays.</p>}
      </header>

      <div className="person-tabs" role="tablist" aria-label="Details">
        {(
          [
            ["overview", "Overview", null],
            [
              "signins",
              "Sign-ins",
              detail.signIns.some((one) => one.newAddress && outcomeText(one.outcome).tone === "bad") ? "!" : null,
            ],
            ["sessions", "Sessions", String(detail.sessions.length)],
            ["history", "History", null],
          ] as const
        ).map(([key, label, count]) => (
          <button
            key={key}
            type="button"
            role="tab"
            id={`${titleId}-${key}`}
            aria-selected={tab === key}
            aria-controls={`${titleId}-${key}-pane`}
            className={tab === key ? "on" : undefined}
            onClick={() => onTab(key)}
          >
            {label}
            {count && <em className={count === "!" ? "alarm" : undefined}>{count}</em>}
          </button>
        ))}
      </div>

      {error && (
        <p className="people-error" role="alert">
          {error}
        </p>
      )}

      <div role="tabpanel" id={`${titleId}-${tab}-pane`} aria-labelledby={`${titleId}-${tab}`} className="person-pane">
        {tab === "overview" && (
          <>
            <TeamsSection person={person} teams={teams} admin={admin} onChange={() => setChangingTeams(true)} />

            <fieldset className="person-sec person-roles" disabled={isYou || !admin}>
              <legend>Role</legend>
              {roles.map((role: Role) => (
                <label key={role} className={`r-${role}${person.role === role ? " on" : ""}`}>
                  <input
                    type="radio"
                    name={`${titleId}-role`}
                    checked={person.role === role}
                    onChange={() => void act(() => api.updateUser(person.id, { role }))}
                  />
                  {role}
                  <span>{roleReach[role]}</span>
                </label>
              ))}
              {isYou && (
                <p className="person-note">
                  This is you. Your own role stays as it is; <Link to="/account">your account</Link> has your password
                  and second factor.
                </p>
              )}
            </fieldset>

            <div className="person-sec">
              <h3>Sign-in</h3>
              <div className="person-line">
                <span className={locked ? "line-icon warn" : "line-icon"} aria-hidden="true">
                  🔑
                </span>
                <div>
                  Password
                  <small>{locked ? "Locked now; a reset lifts the lock" : "Set by the person or an Admin"}</small>
                </div>
                {admin && (
                  <button type="button" className="button small" onClick={() => setResetting(true)}>
                    Reset password
                  </button>
                )}
              </div>
              <div className="person-line">
                <span className={detail.secondFactor ? "line-icon ok" : "line-icon"} aria-hidden="true">
                  ⛨
                </span>
                <div>
                  Second factor
                  <small>
                    {detail.secondFactor
                      ? `Authenticator app since ${formatSince(detail.secondFactor.since, now)} · ${detail.secondFactor.recoveryCodesLeft} recovery codes left`
                      : detail.secondFactorRequired
                        ? "Required; set up at the next sign-in"
                        : "Not set up"}
                  </small>
                </div>
                {admin &&
                  detail.secondFactor &&
                  (confirmRemove ? (
                    <span className="person-confirm">
                      <button
                        type="button"
                        className="button small danger"
                        onClick={() => {
                          setConfirmRemove(false);
                          void act(() => api.removeSecondFactor(person.id));
                        }}
                      >
                        Remove it
                      </button>
                      <button type="button" className="button small quiet" onClick={() => setConfirmRemove(false)}>
                        Keep
                      </button>
                    </span>
                  ) : (
                    <button type="button" className="button small quiet" onClick={() => setConfirmRemove(true)}>
                      Remove
                    </button>
                  ))}
              </div>
              <div className="person-line">
                <span className="line-icon" aria-hidden="true">
                  ⏻
                </span>
                <div id={`${titleId}-signin`}>
                  Can sign in
                  <small>Switching off ends every session and keeps the history</small>
                </div>
                <button
                  type="button"
                  role="switch"
                  className="switch"
                  aria-checked={!person.disabled}
                  aria-labelledby={`${titleId}-signin`}
                  disabled={isYou || !admin}
                  onClick={() => void act(() => api.updateUser(person.id, { disabled: !person.disabled }))}
                />
              </div>
              <div className="person-line">
                <span className="line-icon" aria-hidden="true">
                  ⛬
                </span>
                <div id={`${titleId}-audit`}>
                  Can read the audit trail
                  <small>
                    {person.role === "Admin"
                      ? "Admins always can"
                      : "Besides their role; every read is recorded in the trail (ADR 0041)"}
                  </small>
                </div>
                <button
                  type="button"
                  role="switch"
                  className="switch"
                  aria-checked={person.role === "Admin" || person.auditor === true}
                  aria-labelledby={`${titleId}-audit`}
                  disabled={person.role === "Admin" || !admin}
                  onClick={() => void act(() => api.updateUser(person.id, { auditor: !person.auditor }))}
                />
              </div>
            </div>

            <div className="person-sec">
              <h3>At a glance</h3>
              <dl className="person-facts">
                <dt>Added</dt>
                <dd>
                  {formatWhen(person.createdAt, now)}
                  {detail.addedBy ? `, by ${detail.addedBy}` : ""}
                </dd>
                <FactName name="Last active">
                  The last time they used Veyra: the newest activity of any of their sessions, to within five minutes.
                </FactName>
                <dd>{formatWhen(person.lastActiveAt, now)}</dd>
                <FactName name="Sessions">
                  The browsers where they are signed in now. The Sessions tab lists them and can sign one out.
                </FactName>
                <dd>{detail.sessions.length === 1 ? "1 open" : `${detail.sessions.length} open`}</dd>
                <FactName name="Sign-ins, 30 days">
                  Sign-in attempts of the last 30 days: those that got in, and those refused, such as a wrong password
                  or code. Many failures can mean someone is guessing; the Sign-ins tab shows where they came from.
                </FactName>
                <dd>
                  {detail.signedInLast30Days} signed in, {detail.failedLast30Days} failed
                </dd>
              </dl>
            </div>
          </>
        )}

        {tab === "signins" && (
          <>
            <div className="person-sec">
              <SectionName name="Last 14 days">
                Sign-in attempts per day: those that got in, and failed ones on top in red, so a burst of failures
                stands out at once. A day shows its attempts in the list below.
              </SectionName>
              <SignInDays counts={detail.signInDays} onDay={(day) => showDay(signIns.current, day)} />
            </div>
            <div className="person-sec" ref={signIns}>
              <SectionName name="Latest sign-ins">
                Each attempt, newest first, with how it ended, the address it came from, and the browser. An address not
                seen before is marked, as a sign-in from somewhere new is worth a look.
              </SectionName>
              <SignInList signIns={detail.signIns} now={now} label="Latest sign-ins" />
            </div>
            <p className="person-help">
              Sign-ins are kept 90 days. Only Admins and {person.displayName.split(/\s+/)[0]} see them.
            </p>
          </>
        )}

        {tab === "sessions" && (
          <>
            <div className="person-sec">
              <SectionName name="Open sessions">
                Each browser where they are signed in, with its address, when it started, and its last activity. Sign
                one out to end it at once; a session also ends by itself after a while without activity.
              </SectionName>
              <SessionList
                sessions={detail.sessions}
                now={now}
                onEnd={admin ? (session) => void act(() => api.endUserSession(person.id, session.id)) : undefined}
              />
            </div>
            {admin && detail.sessions.length > 0 && (
              <div className="person-sec">
                <div className="person-line">
                  <div>
                    Sign {person.displayName.split(/\s+/)[0]} out everywhere
                    <small>Every session ends at once; the password stays.</small>
                  </div>
                  <button
                    type="button"
                    className="button small"
                    onClick={() => void act(() => api.endUserSessions(person.id))}
                  >
                    Sign out all
                  </button>
                </div>
              </div>
            )}
            <p className="person-help">A session ends by itself after 8 hours without activity.</p>
          </>
        )}

        {tab === "history" && (
          <>
            <ol className="person-history" aria-label="History">
              {detail.events.map((event, index) => (
                <li key={`${event.at}-${index}`} className={`ev-${event.kind}`}>
                  <b>{eventText(event)}</b>
                  <small>
                    {formatWhen(event.at, now)}
                    {event.by ? ` · by ${event.by}` : " · by Veyra"}
                  </small>
                </li>
              ))}
            </ol>
            <p className="person-help">Changes to an account are kept as long as the account exists.</p>
          </>
        )}
      </div>

      {changingTeams && teams && (
        <ChangeTeamsDialog
          person={person}
          teams={teams}
          onClose={() => setChangingTeams(false)}
          onSaved={() => {
            setChangingTeams(false);
            onTeamsChanged();
          }}
        />
      )}

      {resetting && (
        <ResetPasswordDialog
          person={person}
          locked={locked}
          onClose={() => setResetting(false)}
          onDone={() => {
            setResetting(false);
            void load();
            onChanged();
          }}
        />
      )}
    </section>
  );
}

/** Props for {@link TeamsSection}. */
interface TeamsSectionProps {
  /** The person. */
  person: { id: string; displayName: string; role: Role; disabled: boolean };
  /** Every team, or null before they arrive. */
  teams: Team[] | null;
  /** Whether the signed-in person is an Admin, who changes the teams. */
  admin: boolean;
  /** Opens the change of teams. */
  onChange(): void;
}

/**
 * The person's teams as chips (ADR 0047), a warning when they are in none, the change of teams for Admins, and the way
 * to their effective access.
 */
function TeamsSection({ person, teams, admin, onChange }: TeamsSectionProps) {
  if (!teams) {
    return null;
  }

  const mine = teamsOf(person.id, teams);
  const first = firstName(person.displayName);

  return (
    <div className="person-sec person-teams">
      <SectionName name="Teams">
        Teams decide what {first} sees and which screens {first} opens. Teams add up: {first} gets the most any of them
        allows, capped by the role. Admins see everything whatever their teams.
      </SectionName>
      {mine.length > 0 ? (
        <p className="person-team-chips">
          {mine.map((one) => (
            <TeamChip key={one.id} id={one.id} name={one.name} />
          ))}
        </p>
      ) : (
        <p className={person.role === "Admin" ? "person-note" : "person-banner"}>
          {person.role === "Admin"
            ? `In no team; as an Admin, ${first} sees everything.`
            : `In no team: ${first} sees nothing until added to one.`}
        </p>
      )}
      <p className="person-team-actions">
        {admin && (
          <button type="button" className="button small" onClick={onChange}>
            Change teams
          </button>
        )}
        <Link className="person-access-link" to={`/users/people/${encodeURIComponent(person.id)}`}>
          Effective access
          <AccessIcon name="chevron" size={14} />
        </Link>
      </p>
    </div>
  );
}

/** Props for {@link SectionName} and {@link FactName}. */
interface NamedHelpProps {
  /** The name, such as "Last 14 days". */
  name: string;
  /** What it means, behind the question mark. */
  children: ReactNode;
}

/** A section's heading with a question mark that explains the section (VEY-60). */
function SectionName({ name, children }: NamedHelpProps) {
  return (
    <div className="person-sec-head">
      <h3>{name}</h3>
      <HelpTip label={name}>{children}</HelpTip>
    </div>
  );
}

/** A fact's name with a question mark that explains the fact (VEY-60). */
function FactName({ name, children }: NamedHelpProps) {
  return (
    <dt className="person-fact-name">
      <span>{name}</span>
      <HelpTip label={name}>{children}</HelpTip>
    </dt>
  );
}

/**
 * Brings a day's attempts into view in the list of sign-ins, at that day's first, and pulses it once (ADR 0058), as a
 * day of the chart above opens them. A day the short list does not reach brings the list itself into view.
 *
 * @param section - The section of the list.
 * @param day - The day, as `YYYY-MM-DD` on the viewer's calendar.
 */
function showDay(section: HTMLElement | null, day: string): void {
  const target = section?.querySelector<HTMLElement>(`li[data-day="${day}"]`) ?? section;

  if (!target) {
    return;
  }

  target.scrollIntoView?.({ block: "nearest" });
  target.focus({ preventScroll: true });
  pulseOnce(target);
}

function messageOf(failure: unknown): string {
  return failure instanceof Error ? failure.message : String(failure);
}
