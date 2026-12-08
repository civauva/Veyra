import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { Link } from "react-router";

import { api } from "../api/client";
import type { Follow, FollowKind, MyNotifications, NotifyAbout } from "../api/types";
import { useSession } from "../session/useSession";
import { thingAddress } from "../things/thingId";
import { followKey, followTitle, useFollows } from "../things/useFollows";
import { HelpTip } from "../ui/HelpTip";
import { useHashPulse } from "../ui/useHashPulse";

/** Quiet hours as they are first offered: the night, weekends too (ADR 0065). */
const quietDefaults = { from: "22:00", until: "07:00", weekends: true };

/** The two answers to what the person's emails are about, each with what it means. */
const aboutChoices: { value: NotifyAbout; name: string; says: string }[] = [
  { value: "Following", name: "What I follow", says: "Only incidents on the things you follow." },
  { value: "Everything", name: "Everything my teams see", says: "Every incident on a block your teams see." },
];

/** How each kind of thing is named in the list of follows. */
const kindWords: Record<FollowKind, string> = {
  service: "Service",
  host: "Host",
  database: "Database server",
  container: "Container",
  check: "Uptime check",
};

/** The message of anything thrown. */
function messageOf(failure: unknown): string {
  return failure instanceof Error ? failure.message : String(failure);
}

/** Props for {@link MyNotificationsPanel}. */
interface MyNotificationsPanelProps {
  /** The account's email address, where the emails go. */
  email: string;
}

/**
 * My notifications on the Account page (ADR 0065): whether the person gets their own emails at their account's
 * address, about what they follow or everything their teams see, which levels and resolutions, and quiet hours in the
 * account's time zone; then what they follow, each leading to its thing's page, with Unfollow. They never hear of a
 * block they cannot see. Links to `#my-notifications`, such as Follow's, scroll here and pulse it.
 *
 * @param props - The account's email address.
 */
export function MyNotificationsPanel({ email }: MyNotificationsPanelProps) {
  const titleId = useId();
  const ids = useId();
  const section = useRef<HTMLElement>(null);
  const { state } = useSession();
  const zone = state.status === "signedIn" ? state.session.timeZone : null;
  const [choices, setChoices] = useState<MyNotifications | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  useHashPulse("my-notifications", section, choices !== null || loadError !== null);

  useEffect(() => {
    const abort = new AbortController();

    api
      .myNotifications(abort.signal)
      .then(setChoices)
      .catch((failure: unknown) => {
        if (!abort.signal.aborted) {
          setLoadError(messageOf(failure));
        }
      });

    return () => abort.abort();
  }, []);

  /** Changes one choice; the change is kept only once saved. */
  function change(next: Partial<MyNotifications>) {
    setSaved(false);
    setChoices((current) => (current ? { ...current, ...next } : current));
  }

  async function save(event: FormEvent) {
    event.preventDefault();

    if (!choices) {
      return;
    }

    setBusy(true);
    setError(null);
    setSaved(false);

    try {
      await api.setMyNotifications(choices);
      setSaved(true);
    } catch (failure) {
      setError(messageOf(failure));
    } finally {
      setBusy(false);
    }
  }

  const quiet = choices?.quietHours ?? null;

  return (
    <section
      ref={section}
      id="my-notifications"
      tabIndex={-1}
      className="account-panel account-full notify-panel"
      aria-labelledby={titleId}
      data-assistant-part="emails"
    >
      <div className="account-panel-head">
        <h2 id={titleId}>My notifications</h2>
        <HelpTip label="My notifications">
          Your own emails about incidents, besides the channels an Admin sets up. They go to your account&apos;s address
          and name only the blocks and alerts you may see, one message per incident, with reminders while a Critical is
          not acknowledged.
        </HelpTip>
      </div>

      {loadError && (
        <p className="people-error" role="alert">
          Your notifications could not be read: {loadError}
        </p>
      )}

      {choices && (
        <form className="notify-form" onSubmit={(event) => void save(event)}>
          <div className="account-choice">
            <div>
              <span className="notify-head">
                <span id={`${ids}-email`} className="account-choice-name">
                  Email me at {email}
                </span>
                <HelpTip label="Email me">
                  Switch it on to get email about incidents at your account&apos;s address. A changed address takes
                  effect at once. Off, nothing is sent to you, whatever is set below.
                </HelpTip>
              </span>
              <p id={`${ids}-email-note`} className="account-choice-note">
                {choices.enabled ? "On: email comes as set below." : "Off: no email comes to you."}
              </p>
            </div>
            <button
              type="button"
              role="switch"
              className="switch"
              aria-checked={choices.enabled}
              aria-labelledby={`${ids}-email`}
              aria-describedby={`${ids}-email-note`}
              onClick={() => change({ enabled: !choices.enabled })}
            />
          </div>

          <div className="notify-part">
            <span className="notify-head">
              <span id={`${ids}-about`}>About</span>
              <HelpTip label="About">
                What I follow: only incidents with an alert on a thing you follow, with Follow in its row. Everything my
                teams see: every incident with an alert on a block your teams let you see.
              </HelpTip>
            </span>
            <div className="notify-options" role="radiogroup" aria-labelledby={`${ids}-about`}>
              {aboutChoices.map((choice) => (
                <label key={choice.value} className={choices.about === choice.value ? "on" : undefined}>
                  <input
                    type="radio"
                    name={`${ids}-about-choice`}
                    checked={choices.about === choice.value}
                    onChange={() => change({ about: choice.value })}
                    aria-labelledby={`${ids}-${choice.value}`}
                    aria-describedby={`${ids}-${choice.value}-says`}
                  />
                  <span>
                    <b id={`${ids}-${choice.value}`}>{choice.name}</b>
                    <small id={`${ids}-${choice.value}-says`}>{choice.says}</small>
                  </span>
                </label>
              ))}
            </div>
          </div>

          <div className="notify-part">
            <span className="notify-head">
              <span id={`${ids}-levels`}>Levels</span>
              <HelpTip label="Levels">
                Critical means act now; a Warning needs care within a day. Resolutions tell you an incident you heard of
                is over. Advice is never sent.
              </HelpTip>
            </span>
            <div className="notify-checks" role="group" aria-labelledby={`${ids}-levels`}>
              <label>
                <input
                  type="checkbox"
                  checked={choices.sendCritical}
                  onChange={(event) => change({ sendCritical: event.target.checked })}
                />
                Critical
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={choices.sendWarning}
                  onChange={(event) => change({ sendWarning: event.target.checked })}
                />
                Warning
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={choices.sendResolved}
                  onChange={(event) => change({ sendResolved: event.target.checked })}
                />
                Resolutions
              </label>
            </div>
          </div>

          <div className="notify-part">
            <span className="notify-head">
              <label className="notify-check">
                <input
                  type="checkbox"
                  checked={quiet !== null}
                  onChange={(event) => change({ quietHours: event.target.checked ? quietDefaults : null })}
                />
                Quiet hours
              </label>
              <HelpTip label="Quiet hours">
                Warnings wait until your quiet hours end, then come if they are still needed; one that resolves in the
                night sends nothing in the morning. Criticals always come at once.
              </HelpTip>
            </span>
            {quiet && (
              <div className="notify-quiet">
                <label>
                  From
                  <input
                    type="time"
                    value={quiet.from}
                    required
                    onChange={(event) => change({ quietHours: { ...quiet, from: event.target.value } })}
                  />
                </label>
                <label>
                  Until
                  <input
                    type="time"
                    value={quiet.until}
                    required
                    onChange={(event) => change({ quietHours: { ...quiet, until: event.target.value } })}
                  />
                </label>
                <label className="notify-check">
                  <input
                    type="checkbox"
                    checked={quiet.weekends}
                    onChange={(event) => change({ quietHours: { ...quiet, weekends: event.target.checked } })}
                  />
                  Weekends too
                </label>
              </div>
            )}
            <p className="account-choice-note">
              {zone
                ? `Quiet hours are in your time zone ${zone}.`
                : "Quiet hours are in UTC, until you pick your time zone under Times."}
            </p>
          </div>

          {error && (
            <p className="people-error" role="alert">
              {error}
            </p>
          )}
          {saved && (
            <p className="account-done" role="status">
              Saved.
            </p>
          )}
          <div className="account-right">
            <button type="submit" className="button primary" disabled={busy}>
              Save notifications
            </button>
          </div>
        </form>
      )}

      <FollowList about={choices?.about ?? "Following"} />
    </section>
  );
}

/** The things the person follows, each leading to its page, with Unfollow; or how to follow one. */
function FollowList({ about }: { about: NotifyAbout }) {
  const headId = useId();
  const { follows, error, setFollowed } = useFollows();
  const [failed, setFailed] = useState<string | null>(null);

  function unfollow(thing: Follow) {
    setFailed(null);
    setFollowed(thing, false).catch((failure: unknown) => setFailed(messageOf(failure)));
  }

  return (
    <div className="notify-follows">
      <span className="notify-head">
        <span id={headId}>What you follow</span>
        <HelpTip label="What you follow">
          The services, hosts, database servers, containers, and uptime checks you follow, with Follow in their row.
          With What I follow, these are what you hear of. Each opens its page; Unfollow stops hearing of it.
        </HelpTip>
      </span>
      {error && (
        <p className="people-error" role="alert">
          What you follow could not be read: {error}
        </p>
      )}
      {follows !== null && follows.length === 0 && (
        <p className="account-choice-note">
          {about === "Following"
            ? "You follow nothing yet, so no email comes. "
            : "You follow nothing; with Everything my teams see, that is fine. "}
          Open a service, host, database server, container, or uptime check, and press Follow in its row.
        </p>
      )}
      {follows !== null && follows.length > 0 && (
        <ul className="notify-list" aria-labelledby={headId}>
          {follows.map((thing) => {
            // What people call it, as the server names it: an uptime check by its name, not the id in its address.
            const label = followTitle(thing);

            return (
              <li key={followKey(thing)}>
                <Link to={thingAddress(thing)}>
                  <b>{label}</b>
                  <small>
                    {kindWords[thing.kind]}
                    {thing.environment ? ` · ${thing.environment}` : ""}
                  </small>
                </Link>
                <button
                  type="button"
                  className="button small quiet"
                  aria-label={`Unfollow ${label}`}
                  onClick={() => unfollow(thing)}
                >
                  Unfollow
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {failed && (
        <p className="people-error" role="alert">
          {failed}
        </p>
      )}
    </div>
  );
}
