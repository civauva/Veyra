import { useId, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router";

import { formatDuration } from "../alerts/alertFormat";
import { alertFixPath } from "../alerts/rulePath";
import { ruleName } from "../alerts/ruleWords";
import type { BlockHealth, IncidentContext, IncidentDetails, IncidentSummary } from "../api/types";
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
 *
 * @param props - The incident, its summary, and the open part.
 */
export function IncidentStrip({ id, summary, open }: IncidentStripProps) {
  const [params] = useSearchParams();
  const described = useId();
  const things = summary?.things ?? [];
  const items: { key: string; to: string; label: ReactNode; words: string; tone: string; on: boolean }[] = [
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
    },
  ];

  return (
    <nav className="thing-strip inc-strip" aria-label="In the incident">
      <span className="inc-strip-head" aria-hidden="true">
        In it
      </span>
      <ul>
        {items.map((item) => (
          <li key={item.key}>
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
