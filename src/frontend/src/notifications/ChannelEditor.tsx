import { useEffect, useId, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";

import { api } from "../api/client";
import type {
  ChannelArea,
  ChannelInput,
  ChannelKind,
  ChannelRemindHours,
  ChannelSendMode,
  ChannelWaitMinutes,
  NotificationChannel,
  Team,
} from "../api/types";
import { browserZone, isKnownZone } from "../time/zone";
import { HelpTip } from "../ui/HelpTip";
import {
  areaChoices,
  parseRecipients,
  remindChoices,
  remindWords,
  samplePayload,
  testOutcome,
  waitChoices,
  waitWords,
} from "./channelFormat";
import { ChannelIcon } from "./ChannelIcon";

/** Props for {@link ChannelEditor}. */
interface ChannelEditorProps {
  /** The channel to change, or null to add one. */
  channel: NotificationChannel | null;
  /**
   * Called after the channel was saved.
   *
   * @param saved - The stored channel.
   */
  onSaved(saved: NotificationChannel): void;
  /** Called when the person closes the panel without saving. */
  onClose(): void;
}

/** The message of anything thrown. */
function messageOf(failure: unknown): string {
  return failure instanceof Error ? failure.message : String(failure);
}

/** The two ways a channel is told (ADR 0064), each with the line that says what it means. */
const sendModes: { value: ChannelSendMode; name: string; says: string }[] = [
  {
    value: "Incident",
    name: "One message per incident",
    says: "Related alerts arrive as one message, then only what changes: worse, a reminder, acknowledged, resolved.",
  },
  {
    value: "Alert",
    name: "Every alert",
    says: "A message each time an alert opens, rises, or resolves, as alert documents for receivers that parse them.",
  },
];

/** Quiet hours as a new channel first offers them: the night, weekends too (ADR 0065). */
const quietDefaults = { from: "22:00", until: "07:00", weekends: true };

/**
 * The time zone a channel's quiet hours are kept in: the zone as the browser names it in full, or null when it is none.
 *
 * @param typed - What was typed.
 * @returns The zone's standard name, such as `Europe/Berlin` for `europe/berlin`, or null.
 */
function zoneOf(typed: string): string | null {
  const name = typed.trim();

  return isKnownZone(name) ? new Intl.DateTimeFormat("en-US", { timeZone: name }).resolvedOptions().timeZone : null;
}

/** Props for {@link Choices}. */
interface ChoicesProps<T extends number> {
  /** The group's name, shown above it and read as the group's label. */
  label: string;
  /** What the question mark beside the name explains. */
  help: ReactNode;
  /** The choices, in order. */
  options: readonly T[];
  /** The chosen one. */
  value: T;
  /**
   * A choice's name.
   *
   * @param option - The choice.
   */
  words(option: T): string;
  /**
   * Called when another is chosen.
   *
   * @param option - The choice.
   */
  onChange(option: T): void;
}

/**
 * A row of mutually exclusive choices, such as a wait: native radios, so arrow keys move between them, drawn as one
 * segmented control.
 */
function Choices<T extends number>({ label, help, options, value, words, onChange }: ChoicesProps<T>) {
  const id = useId();

  return (
    <div className="field" role="radiogroup" aria-labelledby={id}>
      <div className="field-head">
        <span id={id}>{label}</span>
        <HelpTip label={label}>{help}</HelpTip>
      </div>
      <div className="wait-choices">
        {options.map((option) => (
          <label key={option} className={option === value ? "on" : undefined}>
            <input type="radio" name={id} checked={option === value} onChange={() => onChange(option)} />
            {words(option)}
          </label>
        ))}
      </div>
    </div>
  );
}

/**
 * The side panel to add or change a channel: webhook or email, its name, where it sends, which alerts it hears of,
 * and how (ADR 0064): one message per incident or every alert, the wait before each level is sent, and reminders. It
 * can send a test before saving. A stored webhook URL is never shown again; leaving the field empty keeps it.
 *
 * Escape closes the panel, and focus starts in the first field and returns to where it was when the panel closes.
 */
export function ChannelEditor({ channel, onSaved, onClose }: ChannelEditorProps) {
  const titleId = useId();
  const first = useRef<HTMLInputElement>(null);
  const [kind, setKind] = useState<ChannelKind>(channel?.kind ?? "Webhook");
  const [name, setName] = useState(channel?.name ?? "");
  const [url, setUrl] = useState("");
  const [recipients, setRecipients] = useState((channel?.emailRecipients ?? []).join("\n"));
  const [sendCritical, setSendCritical] = useState(channel?.sendCritical ?? true);
  const [sendWarning, setSendWarning] = useState(channel?.sendWarning ?? true);
  const [sendResolved, setSendResolved] = useState(channel?.sendResolved ?? true);
  const [sendDigest, setSendDigest] = useState(channel?.sendDigest ?? false);
  const [enabled, setEnabled] = useState(channel?.enabled ?? true);
  // A new channel hears one message per incident, waits 2 minutes for a Critical and 5 for a Warning, and reminds
  // every 4 hours (ADR 0064).
  const [send, setSend] = useState<ChannelSendMode>(channel?.send ?? "Incident");
  const [waitCritical, setWaitCritical] = useState<ChannelWaitMinutes>(channel?.waitCriticalMinutes ?? 2);
  const [waitWarning, setWaitWarning] = useState<ChannelWaitMinutes>(channel?.waitWarningMinutes ?? 5);
  // A channel set to every alert has no reminders; one switched to per incident starts at the default.
  const [remind, setRemind] = useState<ChannelRemindHours>(
    channel && channel.send === "Incident" ? channel.remindHours : 4,
  );
  // Who hears it, of what, and when they may sleep (ADR 0065).
  const [team, setTeam] = useState(channel?.audience.team ?? "");
  const [teams, setTeams] = useState<Team[] | null>(null);
  const [teamsError, setTeamsError] = useState<string | null>(null);
  const [areas, setAreas] = useState<ChannelArea[]>(channel?.areas ?? []);
  const [quiet, setQuiet] = useState(channel?.quietHours !== null && channel?.quietHours !== undefined);
  const [quietFrom, setQuietFrom] = useState(channel?.quietHours?.from ?? quietDefaults.from);
  const [quietUntil, setQuietUntil] = useState(channel?.quietHours?.until ?? quietDefaults.until);
  const [quietZone, setQuietZone] = useState(channel?.quietHours?.timeZone ?? browserZone());
  const [quietWeekends, setQuietWeekends] = useState(channel?.quietHours?.weekends ?? quietDefaults.weekends);
  const zones = useMemo(() => Intl.supportedValuesOf("timeZone"), []);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [test, setTest] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    const abort = new AbortController();

    api
      .listTeams(abort.signal)
      .then(setTeams)
      .catch((failure: unknown) => {
        if (!abort.signal.aborted) {
          setTeams([]);
          setTeamsError(messageOf(failure));
        }
      });

    return () => abort.abort();
  }, []);

  useEffect(() => {
    const before = document.activeElement;
    first.current?.focus();

    return () => {
      if (before instanceof HTMLElement) {
        before.focus();
      }
    };
  }, []);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      // An open explanation takes the Escape for itself (HelpTip), so the panel stays open behind it.
      if (event.key === "Escape" && !event.defaultPrevented) {
        onClose();
      }
    }

    window.addEventListener("keydown", onKey);

    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  /** Ticks or unticks an area, keeping the areas in the order the editor offers them. */
  function toggleArea(area: ChannelArea, on: boolean) {
    const next = new Set(areas);

    if (on) {
      next.add(area);
    } else {
      next.delete(area);
    }

    setAreas(areaChoices.map((choice) => choice.area).filter((one) => next.has(one)));
  }

  /** The input as entered; its quiet hours' time zone must be known, which saving checks first. */
  function input(): ChannelInput {
    const zone = zoneOf(quietZone) ?? quietZone.trim();

    return {
      name,
      kind,
      enabled,
      sendCritical,
      sendWarning,
      sendResolved,
      webhookUrl: kind === "Webhook" && url.trim() ? url.trim() : null,
      emailRecipients: kind === "Email" ? parseRecipients(recipients) : null,
      sendDigest: kind === "Email" && sendDigest,
      send,
      waitCriticalMinutes: waitCritical,
      waitWarningMinutes: waitWarning,
      // Reminders are about incidents, so a channel told of every alert has none.
      remindHours: send === "Incident" ? remind : 0,
      audience: { team: team === "" ? null : team },
      areas,
      quietHours: quiet ? { from: quietFrom, until: quietUntil, timeZone: zone, weekends: quietWeekends } : null,
    };
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    setError(null);

    if (quiet && zoneOf(quietZone) === null) {
      setError("Pick a time zone from the list, such as Europe/Berlin.");

      return;
    }

    setBusy(true);

    try {
      onSaved(channel ? await api.updateChannel(channel.id, input()) : await api.createChannel(input()));
    } catch (failure) {
      setError(messageOf(failure));
    } finally {
      setBusy(false);
    }
  }

  async function sendTest() {
    setBusy(true);
    setError(null);
    setTest(null);

    try {
      const result = await api.testDraft(input(), channel?.id ?? null);
      setTest({ ok: result.succeeded, text: testOutcome(result) });
    } catch (failure) {
      setError(messageOf(failure));
    } finally {
      setBusy(false);
    }
  }

  const keepsUrl = channel?.kind === "Webhook" && kind === "Webhook";

  return (
    <>
      <div className="drawer-shade" aria-hidden="true" onClick={onClose} />
      <aside className="drawer" role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <header className="drawer-head">
          <h2 id={titleId}>{channel ? `Change ${channel.name}` : "Add a channel"}</h2>
          <p>Veyra posts JSON to a webhook, or sends a short email with a link to the alert.</p>
        </header>
        <form className="drawer-form" onSubmit={(event) => void save(event)}>
          <fieldset className="kind-picker" disabled={channel !== null}>
            <legend className="visually-hidden">Kind</legend>
            {(["Webhook", "Email"] as const).map((option) => (
              <label key={option} className={kind === option ? "on" : undefined}>
                <input
                  type="radio"
                  name="kind"
                  value={option}
                  checked={kind === option}
                  onChange={() => setKind(option)}
                />
                <ChannelIcon kind={option} size={18} />
                {option}
              </label>
            ))}
          </fieldset>

          <label className="field">
            <span>Name</span>
            <input
              ref={first}
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder={kind === "Webhook" ? "#ops-alerts" : "On-call"}
              maxLength={80}
              required
            />
          </label>

          {kind === "Webhook" ? (
            <div className="field">
              <label htmlFor={`${titleId}-url`}>URL</label>
              <input
                id={`${titleId}-url`}
                className="mono"
                type="url"
                inputMode="url"
                value={url}
                onChange={(event) => setUrl(event.target.value)}
                placeholder={keepsUrl ? (channel?.webhookUrlHint ?? "") : "https://hooks.slack.com/services/…"}
                required={!keepsUrl}
                autoComplete="off"
                spellCheck={false}
                aria-describedby={`${titleId}-url-help`}
              />
              <small id={`${titleId}-url-help`}>
                {keepsUrl
                  ? "Leave it empty to keep the stored URL. It is not shown again, because it usually holds a token."
                  : "Treated as a secret: after saving, only its start is shown. HTTPS only, except for localhost."}
              </small>
            </div>
          ) : (
            <div className="field">
              <label htmlFor={`${titleId}-recipients`}>Recipients</label>
              <textarea
                id={`${titleId}-recipients`}
                value={recipients}
                onChange={(event) => setRecipients(event.target.value)}
                rows={3}
                placeholder={"oncall@example.com\nlead@example.com"}
                required
                aria-describedby={`${titleId}-recipients-help`}
              />
              <small id={`${titleId}-recipients-help`}>
                One address per line, up to 20. Every address gets the same email.
              </small>
            </div>
          )}

          <fieldset className="field">
            <legend>Levels</legend>
            <div className="send-pills">
              <label className={sendCritical ? "pill on critical" : "pill critical"}>
                <input
                  type="checkbox"
                  checked={sendCritical}
                  onChange={(event) => setSendCritical(event.target.checked)}
                />
                <i aria-hidden="true" />
                Critical
              </label>
              <label className={sendWarning ? "pill on warning" : "pill warning"}>
                <input
                  type="checkbox"
                  checked={sendWarning}
                  onChange={(event) => setSendWarning(event.target.checked)}
                />
                <i aria-hidden="true" />
                Warning
              </label>
              <label className={sendResolved ? "pill on resolved" : "pill resolved"}>
                <input
                  type="checkbox"
                  checked={sendResolved}
                  onChange={(event) => setSendResolved(event.target.checked)}
                />
                <i aria-hidden="true" />
                Resolved
              </label>
            </div>
            <small>
              Critical means act now; a warning needs care within a day. Advice is never sent. Resolved goes only to
              channels that were told about the alert.
            </small>
          </fieldset>

          <div className="field">
            <div className="field-head">
              <label htmlFor={`${titleId}-for`}>For</label>
              <HelpTip label="For">
                Everyone hears of every block. A team&apos;s channel hears only of incidents with an alert on a block in
                the team&apos;s scope, and only if the team may view Alerts; its messages name only the blocks and
                alerts the team sees. Only Admins manage channels, a team&apos;s too.
              </HelpTip>
            </div>
            <select
              id={`${titleId}-for`}
              value={team}
              onChange={(event) => setTeam(event.target.value)}
              aria-describedby={`${titleId}-for-help`}
            >
              <option value="">Everyone</option>
              {team !== "" && teams !== null && !teams.some((one) => one.id === team) && (
                <option value={team} disabled>
                  A deleted team: pick another
                </option>
              )}
              {(teams ?? []).map((one) => (
                <option key={one.id} value={one.id}>
                  {one.name}
                </option>
              ))}
            </select>
            <small id={`${titleId}-for-help`}>
              {teamsError
                ? `The teams could not be read: ${teamsError}`
                : team === ""
                  ? "Every alert of its levels and areas, on every block."
                  : "Only what the team sees, named as the team sees it."}
            </small>
          </div>

          <fieldset className="field" aria-labelledby={`${titleId}-areas`} aria-describedby={`${titleId}-areas-help`}>
            <div className="field-head">
              <span id={`${titleId}-areas`}>Areas</span>
              <HelpTip label="Areas">
                An alert belongs to one area: Services (except jobs&apos;), Databases (except SQL Agent jobs&apos;),
                Hosts and their disks, Containers, Uptime checks and certificates, Jobs, and Veyra&apos;s own. The
                channel hears only of alerts in the areas ticked, and an incident only counts the alerts that do.
              </HelpTip>
            </div>
            <div className="send-pills">
              {areaChoices.map(({ area, covers }) => (
                <label key={area} className={areas.includes(area) ? "pill on area" : "pill area"} title={covers}>
                  <input
                    type="checkbox"
                    checked={areas.includes(area)}
                    onChange={(event) => toggleArea(area, event.target.checked)}
                  />
                  <i aria-hidden="true" />
                  {area}
                </label>
              ))}
            </div>
            <small id={`${titleId}-areas-help`}>
              {areas.length === 0 ? "None ticked means every area." : "Only these areas."}
            </small>
          </fieldset>

          <div className="field" role="radiogroup" aria-labelledby={`${titleId}-send`}>
            <div className="field-head">
              <span id={`${titleId}-send`}>Send</span>
              <HelpTip label="Send">
                One message per incident suits people: a stalled database is one message, not one per alert, and the
                links in it acknowledge or ignore the incident. Keep every alert for a webhook whose receiver parses
                alert documents, until the receiver reads incident documents.
              </HelpTip>
            </div>
            <div className="send-modes">
              {sendModes.map((mode) => (
                <label key={mode.value} className={send === mode.value ? "on" : undefined}>
                  <input
                    type="radio"
                    name={`${titleId}-send-mode`}
                    checked={send === mode.value}
                    onChange={() => setSend(mode.value)}
                    aria-labelledby={`${titleId}-${mode.value}`}
                    aria-describedby={`${titleId}-${mode.value}-says`}
                  />
                  <span>
                    <b id={`${titleId}-${mode.value}`}>{mode.name}</b>
                    <small id={`${titleId}-${mode.value}-says`}>{mode.says}</small>
                  </span>
                </label>
              ))}
            </div>
          </div>

          {sendCritical && (
            <Choices<ChannelWaitMinutes>
              label="Wait before sending a Critical"
              help="How long a Critical waits before it is sent. A blip shorter than the wait sends nothing, and its message shows as not sent on the alert. Now sends at once."
              options={waitChoices}
              value={waitCritical}
              words={waitWords}
              onChange={setWaitCritical}
            />
          )}
          {sendWarning && (
            <Choices<ChannelWaitMinutes>
              label="Wait before sending a Warning"
              help="How long a Warning waits before it is sent. A blip shorter than the wait sends nothing, and its message shows as not sent on the alert. A warning can wait a day, so a longer wait costs little."
              options={waitChoices}
              value={waitWarning}
              words={waitWords}
              onChange={setWaitWarning}
            />
          )}
          {send === "Incident" && (
            <Choices<ChannelRemindHours>
              label="Remind while nobody acknowledged it"
              help="Critical incidents only: while one is open and nobody acknowledged it, the channel hears of it again at this interval. Acknowledging it, or its going quiet, stops the reminders."
              options={remindChoices}
              value={remind}
              words={remindWords}
              onChange={setRemind}
            />
          )}

          <div className="field switch-field">
            <input
              id={`${titleId}-quiet`}
              type="checkbox"
              checked={quiet}
              onChange={(event) => setQuiet(event.target.checked)}
              aria-describedby={`${titleId}-quiet-help`}
            />
            <span className="field-head">
              <label htmlFor={`${titleId}-quiet`}>Quiet hours</label>
              <HelpTip label="Quiet hours">
                Warnings wait until quiet hours end, then go if they are still needed; a warning that resolves in the
                night sends nothing in the morning. Criticals always come at once, and so do their reminders.
              </HelpTip>
            </span>
            <small id={`${titleId}-quiet-help`}>
              {quiet ? "Warnings wait for the morning; criticals do not." : "Off: every message goes when it is due."}
            </small>
          </div>
          {quiet && (
            <div className="field quiet-times">
              <label>
                From
                <input type="time" value={quietFrom} required onChange={(event) => setQuietFrom(event.target.value)} />
              </label>
              <label>
                Until
                <input
                  type="time"
                  value={quietUntil}
                  required
                  onChange={(event) => setQuietUntil(event.target.value)}
                />
              </label>
              <label className="quiet-zone">
                Time zone
                <input
                  list={`${titleId}-zones`}
                  value={quietZone}
                  autoComplete="off"
                  spellCheck={false}
                  onChange={(event) => setQuietZone(event.target.value)}
                />
              </label>
              <datalist id={`${titleId}-zones`}>
                {zones.map((zone) => (
                  <option key={zone} value={zone} />
                ))}
              </datalist>
              <label className="quiet-weekends">
                <input
                  type="checkbox"
                  checked={quietWeekends}
                  onChange={(event) => setQuietWeekends(event.target.checked)}
                />
                Weekends too
              </label>
            </div>
          )}

          {kind === "Email" && (
            <div className="field switch-field">
              <input
                id={`${titleId}-digest`}
                type="checkbox"
                checked={sendDigest}
                onChange={(event) => setSendDigest(event.target.checked)}
                aria-describedby={`${titleId}-digest-help`}
              />
              <label htmlFor={`${titleId}-digest`}>Weekly digest</label>
              <small id={`${titleId}-digest-help`}>
                Once a week, the week's alerts, job runs, and Veyra's own use. Its day and hour are on Settings, under
                Notifications and email.
              </small>
            </div>
          )}

          <div className="field switch-field">
            <input
              id={`${titleId}-enabled`}
              type="checkbox"
              checked={enabled}
              onChange={(event) => setEnabled(event.target.checked)}
              aria-describedby={`${titleId}-enabled-help`}
            />
            <label htmlFor={`${titleId}-enabled`}>Switched on</label>
            <small id={`${titleId}-enabled-help`}>A channel that is off receives nothing, not even later.</small>
          </div>

          {kind === "Webhook" && (
            <div className="field">
              <span>What Veyra sends</span>
              <pre className="payload">{samplePayload(window.location.origin, send)}</pre>
              <small>
                The <code>text</code> field makes it readable in Slack and Mattermost incoming webhooks as it is.
              </small>
            </div>
          )}

          {error && (
            <p className="drawer-error" role="alert">
              {error}
            </p>
          )}
          {test && (
            <p className={test.ok ? "drawer-test ok" : "drawer-test bad"} role="status">
              {test.text}
            </p>
          )}

          <div className="drawer-actions">
            <button type="button" className="button" disabled={busy} onClick={() => void sendTest()}>
              Send test
            </button>
            <span className="grow" />
            <button type="button" className="button quiet" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="button primary" disabled={busy}>
              {channel ? "Save changes" : "Save channel"}
            </button>
          </div>
        </form>
      </aside>
    </>
  );
}
