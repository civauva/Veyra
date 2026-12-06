import type { SessionInfo, SignInAttempt, SignInDays as SignInDayCounts } from "../api/types";
import { localDay, localDayName } from "../time/zone";
import { TimeChart } from "../ui/instruments";
import { formatSince, formatWhen, outcomeText } from "./userFormat";

/** Props for {@link SignInDays}. */
interface SignInDaysProps {
  /** Every attempt of the last 14 days, counted per day on the server on the viewer's calendar (VEY-68). */
  counts: SignInDayCounts;
  /**
   * Shows a day's attempts, as the list below brought into view at that day's first. Left out, the days only show
   * their counts.
   */
  onDay?: (day: string) => void;
}

/**
 * Sign-in attempts of the last 14 days, one bar per day on the shared time chart (ADR 0058): those that got in, and
 * those refused on top in red, so a burst of wrong passwords stands out at once. A day with attempts shows them in
 * the list below; a day without stands for nothing more.
 */
export function SignInDays({ counts, onDay }: SignInDaysProps) {
  const now = new Date();
  // Each day sits at its noon, so the axis names the day on any calendar near the server's.
  const at = (day: string) => `${day}T12:00:00.000Z`;
  const byAt = new Map(counts.days.map((day) => [at(day.day), day]));

  return (
    <div className="signin-days">
      <TimeChart
        title={`Last 14 days: ${counts.signedIn} signed in, ${counts.failed} failed`}
        kind="bars"
        format={(value) => String(value)}
        height={96}
        series={[
          {
            name: "Signed in",
            color: "color-mix(in srgb, var(--ok-fg) 60%, transparent)",
            latest: counts.signedIn,
            points: counts.days.map((day) => ({ at: at(day.day), value: day.signedIn })),
          },
          {
            name: "Failed",
            color: "var(--error-fg)",
            latest: counts.failed,
            points: counts.days.map((day) => ({ at: at(day.day), value: day.failed })),
          },
        ]}
        momentWords={(moment) => {
          const day = byAt.get(moment.at);

          return day ? `${localDayName(day.day, now)}: ${day.signedIn} signed in, ${day.failed} failed` : moment.at;
        }}
        moment={(moment) => {
          const day = byAt.get(moment.at);

          return onDay && day && day.signedIn + day.failed > 0
            ? { onOpen: () => onDay(day.day), says: "Click to show its attempts in the list below" }
            : null;
        }}
      />
    </div>
  );
}

/** Props for {@link SignInList}. */
interface SignInListProps {
  /** The attempts, newest first. */
  signIns: SignInAttempt[];
  /** The current time. */
  now: Date;
  /** The list's accessible name. */
  label: string;
}

/** Sign-in attempts with how they ended, address, and browser, newest first. */
export function SignInList({ signIns, now, label }: SignInListProps) {
  if (signIns.length === 0) {
    return <p className="person-help">No sign-in attempts in the last 90 days.</p>;
  }

  return (
    <ul className="signin-list" aria-label={label}>
      {signIns.map((attempt, index) => {
        const { text, tone } = outcomeText(attempt.outcome);

        return (
          <li key={`${attempt.at}-${index}`} className={tone} data-day={localDay(attempt.at)} tabIndex={-1}>
            <span className="dot" aria-hidden="true" />
            <div>
              <b>{text}</b>
              <small>
                {[formatWhen(attempt.at, now), attempt.address, attempt.browser].filter(Boolean).join(" · ")}
              </small>
              {attempt.newAddress && <span className="new-address">Address not seen before</span>}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

/** Props for {@link SessionList}. */
interface SessionListProps {
  /** The open sessions. */
  sessions: SessionInfo[];
  /** The current time. */
  now: Date;
  /** Ends a session; without it, as for someone who may only read, the sessions have no Sign out. */
  onEnd?: (session: SessionInfo) => void;
}

/** Open sessions with their browser, address, and last activity, each with a way to sign it out. */
export function SessionList({ sessions, now, onEnd }: SessionListProps) {
  if (sessions.length === 0) {
    return <p className="person-help">Not signed in anywhere right now.</p>;
  }

  return (
    <ul className="session-list" aria-label="Sessions">
      {sessions.map((session) => {
        const recent = now.getTime() - new Date(session.lastActiveAt).getTime() < 15 * 60_000;

        return (
          <li key={session.id} className={session.current ? "here" : undefined} aria-label={session.browser}>
            <span className="session-icon" aria-hidden="true">
              {/iPhone|Android|iPad/.test(session.browser) ? "▯" : "▭"}
            </span>
            <div>
              <b>
                {session.browser}
                {session.current && <span className="here-tag">this one</span>}
              </b>
              <small>
                {[session.address, `since ${formatSince(session.startedAt, now)}`].filter(Boolean).join(" · ")}
                {session.method === "RecoveryCode" ? ", with a recovery code" : ""}
              </small>
              <span className={recent ? "session-live" : "session-live idle"}>
                {session.current ? "Active now" : `Active ${inSentence(formatWhen(session.lastActiveAt, now))}`}
              </span>
            </div>
            {!session.current && onEnd && (
              <button type="button" className="button small" onClick={() => onEnd(session)}>
                Sign out
              </button>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** Lower-cases a leading Today or Yesterday, for use inside a sentence. */
function inSentence(when: string): string {
  return when.replace(/^(Today|Yesterday)/, (word) => word.toLowerCase());
}
