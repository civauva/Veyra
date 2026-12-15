import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router";

import { deliveryAt, deliveryNote, deliveryTag, formatDuration } from "../alerts/alertFormat";
import { alertFixPath } from "../alerts/rulePath";
import { ruleName } from "../alerts/ruleWords";
import type {
  AlertDelivery,
  BlockHealth,
  IncidentContext,
  IncidentDetails,
  IncidentItem,
  IncidentSummary,
} from "../api/types";
import { formatClock } from "../logs/format";
import { LineChart } from "../metrics/LineChart";
import { carryTime } from "../time/carryTime";
import { BlockArt } from "../ui/BlockArt";
import { HelpTip } from "../ui/HelpTip";
import {
  effectLine,
  incidentPath,
  incidentTime,
  spreadSentence,
  thingHeadline,
  thingKey,
  togetherLines,
  viaWords,
  type IncidentPart,
} from "./incidentShape";
import { actOf, noticeWords, quietWords } from "./incidentWords";
import type { IncidentAct } from "./useIncidents";
import "../things/things.css";
import "./incidents.css";

/** A health's dot tone and its words for screen readers. */
const healthTone: Record<BlockHealth, { tone: string; word: string }> = {
  Critical: { tone: "bad", word: "critical" },
  Warning: { tone: "warn", word: "warning" },
  Ok: { tone: "ok", word: "resolved" },
  Unknown: { tone: "", word: "no state" },
};

/** The colours of the lines of the chart of the things together, in the strip's order. */
const lineColors = ["var(--error-fg)", "var(--accent)", "var(--warning-fg)", "var(--info-fg)", "var(--metric-violet)"];

/** The words of the areas an incident's thing opens, as the things' strips name them. */
const areaLabels: Record<string, string> = {
  now: "Now",
  routes: "Routes",
  runtime: "Runtime",
  dependencies: "Dependencies",
  logs: "Logs",
  checks: "Checks",
  resources: "Resources",
  programs: "Programs",
  containers: "Containers",
  live: "Live",
  queries: "Queries",
  blocking: "Blocking",
  backups: "Backups",
  storage: "Storage",
  jobs: "Jobs",
  events: "Events",
  server: "Server",
  outages: "Outages",
  runs: "Runs",
};

/**
 * An area's name, as the thing's strip says it.
 *
 * @param area - The area's id, such as `blocking`.
 * @returns Its name, such as `Blocking`.
 */
export function areaLabel(area: string): string {
  return areaLabels[area] ?? `${area.slice(0, 1).toUpperCase()}${area.slice(1)}`;
}

/** Props for {@link IncidentRow}. */
export interface IncidentRowProps {
  /** The incident as its own read answers it, so acknowledging shows at once. */
  incident: IncidentDetails["incident"];
  /** How long it has been open, or was, in seconds, as the server counted it when last read. */
  openSeconds: number;
  /** Its row and strip; null until read, when the row shows the title alone. */
  summary: IncidentSummary | null;
  /** The runbook of its likely cause's rule, or of another of its rules; null for none. */
  runbook: IncidentDetails["runbooks"][number] | null;
  /** Whether the person may acknowledge it: Editors and Admins. */
  mayAcknowledge: boolean;
  /** Whether an acknowledgement is being saved. */
  saving: boolean;
  /**
   * Acknowledges it, or takes the acknowledgement back.
   *
   * @param acknowledged - Whether to acknowledge it.
   */
  onAcknowledge(acknowledged: boolean): void;
}

/**
 * An incident's row (ADR 0058), as a thing's: its name, how long it is open, one line of its effect, and who
 * acknowledged it; Acknowledge for Editors, and its runbook, or how to fix its likely cause.
 *
 * @param props - The incident, its summary, its runbook, and the acknowledgement.
 */
export function IncidentRow({
  incident,
  openSeconds,
  summary,
  runbook,
  mayAcknowledge,
  saving,
  onAcknowledge,
}: IncidentRowProps) {
  const ongoing = incident.state !== "resolved";
  const tone = !ongoing ? "ok" : incident.severity === "Critical" ? "bad" : "warn";
  const open = formatDuration(openSeconds * 1000);
  const cause = summary?.things[0];

  return (
    <div className="inc-row">
      <BlockArt kind="incident" tone={tone} size="medium" />
      <div className="inc-row-text">
        <h1>{incident.title}</h1>
        <p className="inc-row-line">
          <span className={`inc-chip ${tone}`}>
            <span className="inc-dot" aria-hidden="true" />
            {ongoing
              ? `${incident.state === "acknowledged" ? "Acknowledged" : "Open"} · ${open}`
              : `Resolved · ${open}`}
          </span>
          {summary && <span className={`inc-effect ${tone}`}>{effectLine(summary)}</span>}
          <span className="inc-key">{incident.key}</span>
        </p>
        <IncidentQuiet incident={incident} />
      </div>
      <div className="inc-row-actions">
        <p className="inc-ack">
          {incident.acknowledgedBy ? `Acknowledged by ${incident.acknowledgedBy}` : "Nobody has acknowledged it"}
        </p>
        <div>
          {mayAcknowledge && ongoing && (
            <button
              type="button"
              className="inc-button primary"
              disabled={saving}
              onClick={() => onAcknowledge(incident.state !== "acknowledged")}
            >
              {incident.state === "acknowledged" ? "Take back" : "Acknowledge"}
            </button>
          )}
          {runbook ? (
            <a className="inc-button" href={runbook.url} target="_blank" rel="noreferrer noopener">
              Runbook: {ruleName(runbook.rule).toLowerCase()} ›
            </a>
          ) : (
            cause && (
              <Link className="inc-button" to={alertFixPath(cause.alertId)}>
                How to fix it ›
              </Link>
            )
          )}
        </div>
      </div>
    </div>
  );
}

/** Props for {@link IncidentStrip}. */
export interface IncidentStripProps {
  /** The incident's id. */
  id: string;
  /** Its summary; null until read, when the strip offers Now and Timeline. */
  summary: IncidentSummary | null;
  /** The open part. */
  open: IncidentPart;
}

/**
 * An incident's strip (ADR 0058): Now, then the things in it with the likely cause first, then Timeline, each with its
 * state's dot, said in words for screen readers too. The open part is marked; every link keeps the time range.
 * Timeline is a history, so only Advanced offers it: its item carries `advanced-only` (VEY-242).
 *
 * @param props - The incident, its summary, and the open part.
 */
export function IncidentStrip({ id, summary, open }: IncidentStripProps) {
  const [params] = useSearchParams();
  const described = useId();
  const things = summary?.things ?? [];
  const items: {
    key: string;
    to: string;
    label: ReactNode;
    words: string;
    tone: string;
    on: boolean;
    advanced?: boolean;
  }[] = [
    {
      key: "now",
      to: incidentPath(id),
      label: "Now",
      words: summary ? `the incident, ${healthTone[summary.health].word}` : "the incident",
      tone: summary ? healthTone[summary.health].tone : "",
      on: open.kind === "now",
    },
    ...things.map((thing) => ({
      key: thingKey(thing),
      to: incidentPath(id, thing),
      label: (
        <>
          {thing.label}
          {thing.cause && <span className="inc-cause">cause</span>}
        </>
      ),
      words: `${thing.cause ? "the likely cause, " : ""}${healthTone[thing.health].word}`,
      tone: healthTone[thing.health].tone,
      on: open.kind === "thing" && thingKey(open.thing) === thingKey(thing),
    })),
    {
      key: "timeline",
      to: incidentPath(id, "timeline"),
      label: "Timeline",
      words: "what happened in order",
      tone: "",
      on: open.kind === "timeline",
      // A history, so only Advanced offers it (VEY-242); Simple says what spreads and how to fix it.
      advanced: true,
    },
  ];

  return (
    <nav className="thing-strip inc-strip" aria-label="In the incident">
      <span className="inc-strip-head" aria-hidden="true">
        In it
      </span>
      <ul>
        {items.map((item) => (
          <li key={item.key} className={item.advanced ? "advanced-only" : undefined}>
            <Link
              to={carryTime(item.to, incidentTime(summary, params))}
              className={item.on ? "thing-area on" : "thing-area"}
              aria-current={item.on ? "page" : undefined}
              aria-describedby={`${described}-${item.key}`}
            >
              <span className={`thing-dot ${item.tone}`} aria-hidden="true" />
              {item.label}
            </Link>
            <span id={`${described}-${item.key}`} className="visually-hidden">
              {item.words}
            </span>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/** Props for {@link IncidentNow}. */
export interface IncidentNowProps {
  /** The incident's summary. */
  summary: IncidentSummary;
  /** What surrounds it, with the charts of its things; null until read. */
  context: IncidentContext | null;
}

/**
 * An incident's Now (ADR 0058): one sentence on what spreads where and what ends it, one chart of its things together,
 * and how it spreads, the cause first. Each thing leads to its part under the strip.
 *
 * @param props - The summary and the context.
 */
export function IncidentNow({ summary, context }: IncidentNowProps) {
  const [params] = useSearchParams();
  const cause = summary.things[0];
  const lines = togetherLines(summary, context);
  const tone = summary.state === "resolved" ? "ok" : summary.health === "Critical" ? "bad" : "warn";
  const titleId = useId();

  return (
    <section className={`inc-now ${tone}`} aria-labelledby={titleId}>
      <header className="inc-now-head">
        <span className={`inc-chip ${tone}`}>
          {summary.state === "resolved" ? "Resolved" : summary.health === "Critical" ? "Critical" : "Warning"}
        </span>
        <h2 id={titleId}>{cause ? `${cause.label} is the likely cause` : "What happens"}</h2>
        <HelpTip label="the likely cause">
          {summary.causeReason === "depended-on"
            ? "The likely cause is the thing the most others in the incident depend on: the host they run on, or what they call, from the traces. Fixing it first usually ends the rest."
            : "None of the things in the incident depends on another, so the likely cause is the one whose alert opened first."}
        </HelpTip>
      </header>
      <p className="inc-sentence">{spreadSentence(summary)}</p>
      <div className="inc-now-body">
        <div className="inc-together">
          <h3>The things together, each against its own peak</h3>
          {lines.length > 0 ? (
            <LineChart
              title="The things of the incident together, each as a share of its own highest point"
              format={(value) => `${Math.round(value * 100)}%`}
              max={1}
              height={150}
              series={lines.map((one, index) => ({
                line: one.line,
                color: lineColors[index] ?? "var(--faint)",
                dashed: index > 1,
              }))}
            />
          ) : (
            <p className="inc-muted">{context ? "No thing of the incident has a chart around it." : "Reading…"}</p>
          )}
        </div>
        <div className="inc-spread">
          <h3>How it spreads</h3>
          <ol>
            {summary.things.map((thing) => (
              <li key={thingKey(thing)}>
                <span className={`thing-dot ${healthTone[thing.health].tone}`} aria-hidden="true" />
                <Link to={carryTime(incidentPath(summary.id, thing), incidentTime(summary, params))}>
                  {thing.label}
                </Link>
                <span className="inc-spread-what">
                  {thingHeadline(thing)}
                  {cause && !thing.cause ? ` · ${viaWords(thing, cause)}` : thing.cause ? " · the likely cause" : ""}
                </span>
              </li>
            ))}
          </ol>
        </div>
      </div>
    </section>
  );
}

/**
 * The short Timeline (ADR 0058): when each thing's trouble began, each opening that thing under the strip, who
 * acknowledged the incident, and when it ended, from the summary. Advanced adds every moment below it.
 *
 * @param props.summary - The incident's summary.
 */
export function IncidentTimelineShort({ summary }: { summary: IncidentSummary }) {
  const [params] = useSearchParams();
  const moments: { at: string; what: string; tone: string; to?: string }[] = [
    ...summary.things.map((thing) => ({
      at: thing.openedAt,
      what: `${thingHeadline(thing)}${thing.cause ? " · the likely cause" : ""}`,
      tone: healthTone[thing.health].tone || "ok",
      to: carryTime(incidentPath(summary.id, thing), incidentTime(summary, params)),
    })),
    ...(summary.acknowledgedAt
      ? [{ at: summary.acknowledgedAt, what: `Acknowledged by ${summary.acknowledgedBy ?? "someone"}`, tone: "ok" }]
      : []),
    ...(summary.resolvedAt ? [{ at: summary.resolvedAt, what: "Every alert resolved", tone: "ok" }] : []),
  ].sort((a, b) => Date.parse(a.at) - Date.parse(b.at));

  return (
    <section className="inc-timeline" aria-label="What happened">
      <header className="inc-now-head">
        <h2>What happened</h2>
        <HelpTip label="What happened">
          When each thing&apos;s alert opened, the likely cause marked, who acknowledged the incident, and when it
          ended. Each thing opens under the strip. Advanced adds every alert, notification, and signal below.
        </HelpTip>
      </header>
      <ol>
        {moments.map((moment, index) => (
          <li key={index}>
            <span className="inc-clock">{formatClock(moment.at)}</span>
            <span className={`thing-dot ${moment.tone}`} aria-hidden="true" />
            {moment.to ? <Link to={moment.to}>{moment.what}</Link> : <span>{moment.what}</span>}
          </li>
        ))}
      </ol>
    </section>
  );
}

/**
 * The line of a quiet incident (ADR 0064): since when it has had no open alert and when it resolves, with what that
 * means. Nothing for an incident with an open alert, or one that resolved.
 *
 * @param props.incident - The incident.
 */
export function IncidentQuiet({ incident }: { incident: IncidentItem }) {
  const words = quietWords(incident);

  if (!words) {
    return null;
  }

  return (
    <p className="inc-quiet">
      <span className="inc-quiet-dot" aria-hidden="true" />
      {words}
      <HelpTip label="Quiet">
        Every alert of the incident has ended, so it is quiet. It resolves at the time shown unless a related alert
        opens first; then it is open again, so an alert that comes and goes stays one incident and one thread of
        messages. A quiet incident sends no reminders.
      </HelpTip>
    </p>
  );
}

/** Props for {@link IncidentActConfirm}. */
export interface IncidentActConfirmProps {
  /** The incident, as read last. */
  incident: IncidentItem;
  /** Whether the person may acknowledge and ignore: Editors and Admins whose teams let them change alerts. */
  mayAct: boolean;
  /**
   * Does the act, once confirmed.
   *
   * @param act - What to do.
   * @returns A promise that rejects with the reason when the server refused.
   */
  act(act: IncidentAct): Promise<void>;
}

/** The message of anything thrown. */
function messageOf(failure: unknown): string {
  return failure instanceof Error ? failure.message : String(failure);
}

/**
 * The one question a message's link leads to (ADR 0064): the links in a message never change anything, because mail
 * scanners and link previews open them, so `?act=acknowledge` or `?act=ignore` asks here first. An Editor or Admin
 * confirms or says not now; a Viewer reads why they cannot, and a resolved incident says so. Once answered, `act`
 * leaves the address without a new history entry, so Back does not ask again.
 *
 * Focus moves to the question when it appears, so a screen reader reads it and the next Tab reaches its button.
 *
 * @param props - The incident, whether the person may act, and the act.
 */
export function IncidentActConfirm({ incident, mayAct, act }: IncidentActConfirmProps) {
  const [params, setParams] = useSearchParams();
  const asked = actOf(params.get("act"));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const card = useRef<HTMLElement>(null);
  const titleId = useId();

  useEffect(() => {
    if (asked) {
      card.current?.focus();
    }
  }, [asked]);

  if (!asked) {
    return done ? (
      <p className="inc-done" role="status">
        {done}
      </p>
    ) : null;
  }

  const close = () =>
    setParams(
      (before) => {
        const next = new URLSearchParams(before);
        next.delete("act");

        return next;
      },
      { replace: true },
    );

  async function confirm(what: IncidentAct) {
    setBusy(true);
    setError(null);

    try {
      await act(what);
      setDone(
        what === "acknowledge"
          ? `You acknowledged ${incident.key}. Everyone told about it hears that you took it.`
          : `${incident.key}'s alerts are ignored for 1 hour. It resolves once it has been quiet.`,
      );
      close();
    } catch (failure) {
      setError(messageOf(failure));
    } finally {
      setBusy(false);
    }
  }

  const question =
    asked === "acknowledge" ? `Acknowledge ${incident.key}?` : `Ignore ${incident.key}'s alerts for 1 hour?`;
  const doing = asked === "acknowledge" ? `acknowledge ${incident.key}` : `ignore ${incident.key}'s alerts`;
  let title = question;
  let body: ReactNode;
  let answerable = false;

  if (incident.state === "resolved") {
    title = `${incident.key} is already resolved`;
    body = `Its alerts ended, so there is nothing to ${asked === "acknowledge" ? "acknowledge" : "ignore"}.`;
  } else if (asked === "acknowledge" && incident.state === "acknowledged") {
    title = `${incident.key} is already acknowledged`;
    body = `${incident.acknowledgedBy ?? "Someone"} took it, and everyone told about it heard so.`;
  } else if (!mayAct) {
    title = `You cannot ${doing}`;
    body =
      "Acknowledging and ignoring take an Editor or Admin whose teams let them change alerts. Ask one of them; the incident is below.";
  } else {
    answerable = true;
    body =
      asked === "acknowledge"
        ? "Everyone told about it hears that you took it, and its reminders stop."
        : "Each open alert of it is ignored on its line for one hour, so it ends as Ignored and the incident goes quiet. An alert that comes back after the hour opens again.";
  }

  return (
    <section ref={card} className={answerable ? "inc-act" : "inc-act info"} aria-labelledby={titleId} tabIndex={-1}>
      <div className="inc-act-text">
        <h2 id={titleId}>{title}</h2>
        <p>{body}</p>
        {error && (
          <p className="inc-act-error" role="alert">
            {error}
          </p>
        )}
      </div>
      <div className="inc-act-buttons">
        {answerable ? (
          <>
            <button type="button" className="inc-button primary" disabled={busy} onClick={() => void confirm(asked)}>
              {asked === "acknowledge" ? "Acknowledge" : "Ignore for 1 hour"}
            </button>
            <button type="button" className="inc-button" disabled={busy} onClick={close}>
              Not now
            </button>
          </>
        ) : (
          <button type="button" className="inc-button" onClick={close}>
            Close
          </button>
        )}
      </div>
    </section>
  );
}

/** Props for {@link IncidentMessages}. */
export interface IncidentMessagesProps {
  /** The incident's own messages, oldest first. */
  messages: AlertDelivery[];
  /** When the incident opened, for a message with no time of its own. */
  openedAt: string;
}

/**
 * The incident's own messages to channels set to one message per incident (ADR 0064): each with its channel, what it
 * told, its state, and when it went or is due. A skipped message says why, without looking like a failure.
 *
 * @param props - The messages and when the incident opened.
 */
export function IncidentMessages({ messages, openedAt }: IncidentMessagesProps) {
  const titleId = useId();

  return (
    <section className="inc-messages" aria-labelledby={titleId}>
      <header className="inc-now-head">
        <h2 id={titleId}>Messages</h2>
        <HelpTip label="Messages">
          What channels set to one message per incident heard about it, oldest first: when it opened, became Critical,
          was acknowledged, or resolved, and the reminders. A message waits its channel&apos;s wait before it goes, so
          one marked not sent was not needed any more, for example because the incident resolved within the wait.
        </HelpTip>
      </header>
      {messages.length === 0 ? (
        <p className="inc-muted">No channel set to one message per incident heard of it.</p>
      ) : (
        <ol>
          {messages.map((message, index) => {
            const tag = deliveryTag(message);
            const note = deliveryNote(message);

            return (
              <li key={index} className={tag.tone}>
                <span className="inc-clock">{formatClock(deliveryAt(message, openedAt))}</span>
                <span>
                  <b>{message.notice ? noticeWords(message.notice) : "Message"}</b> to{" "}
                  {message.channelKind === "Email" ? "email" : "webhook"} {message.channelName}
                  {note && <small>{note}</small>}
                </span>
                <span className={`inc-tag ${tag.tone}`}>{tag.text}</span>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
