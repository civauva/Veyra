import { Suspense, useId, useRef, type ComponentType, type ReactNode } from "react";
import { Link, useNavigate, useParams, useSearchParams, type NavigateFunction, type Params } from "react-router";

import { screenOf } from "../../../app/look";
import { routeById } from "../../../app/routes";
import { useAssistantPage } from "../../../assistant";
import { blockLink } from "../../../alerts/alertFigures";
import { deliveryAt, deliveryNote, deliveryTag } from "../../../alerts/alertFormat";
import { levelTone } from "../../../alerts/alertLevels";
import { alertFixPath } from "../../../alerts/rulePath";
import { ruleGuidance } from "../../../alerts/ruleGuidance";
import { alertTitle, formatMeasure, formatThreshold, ruleName, subjectLabel } from "../../../alerts/ruleWords";
import type {
  AlertBlock,
  AlertDelivery,
  IncidentChart,
  IncidentContext,
  IncidentDetails,
  IncidentSummary,
  IncidentThing,
} from "../../../api/types";
import { formatBytes } from "../../../home/homeFormat";
import {
  areaLabel,
  IncidentActConfirm,
  IncidentNow,
  IncidentRow,
  IncidentStrip,
  IncidentTimelineShort,
} from "../../../incidents/IncidentParts";
import {
  incidentPath,
  incidentTime,
  openIncidentPart,
  thingHeadline,
  thingKey,
} from "../../../incidents/incidentShape";
import { momentWords, noticeWords, useMayAcknowledge } from "../../../incidents/incidentWords";
import { useIncident } from "../../../incidents/useIncidents";
import { formatClock, formatTime } from "../../../logs/format";
import { levelName } from "../../../logs/levelWords";
import { LineChart } from "../../../metrics/LineChart";
import { readThingId, thingAddress, type ThingRef } from "../../../things/thingId";
import { exploreWith } from "../../../explore/exploreAddress";
import { carryTime } from "../../../time/carryTime";
import { Embedded } from "../../../ui/embedded";
import { FixSteps } from "../../../ui/FixSteps";
import { HelpTip } from "../../../ui/HelpTip";
import { ScreenBar, type Crumb } from "../../../ui/ScreenBar";
import { useHashPulse } from "../../../ui/useHashPulse";
import { useViewMode } from "../../../ui/ViewToggle";
import { consoleLook } from "..";
import { SqlFigure, stepWords, timeWords } from "../database/sqlParts";
import { incidentAssistant } from "./ConsoleIncident.assistant";
import "./consoleIncidents.css";
import { HiddenValue, SensitiveText } from "../../../ui/HiddenValue";
import { isHidden } from "../../../ui/hidden";
import { BusyBox } from "../../../ui/BusyBox";

/** One moment of the merged timeline. */
interface Moment {
  at: string;
  title: string;
  /** More about it; a signal's detail may be hidden for the person's teams (ADR 0047). */
  detail: ReactNode;
  /** Its dot and tag; off is neutral, for a message not sent because nothing needed it (ADR 0064). */
  tone: "bad" | "warn" | "ok" | "info" | "off";
  tag: string;
}

/**
 * A message to a channel as a moment of the timeline: when it went or is due, its channel and, when it did not go
 * through or was not sent, why. A skipped one is neutral, never a failure (ADR 0064).
 *
 * @param delivery - The message.
 * @param title - What it told.
 * @param at - When what caused it happened, for a message with no time of its own.
 * @returns The moment.
 */
function messageMoment(delivery: AlertDelivery, title: string, at: string): Moment {
  const tag = deliveryTag(delivery);
  const note = deliveryNote(delivery);
  const channel = `${delivery.channelKind === "Email" ? "Email" : "Webhook"} to ${delivery.channelName}`;

  return {
    at: deliveryAt(delivery, at),
    title,
    detail: note ? `${channel} · ${note}` : channel,
    tone: tag.tone === "bad" ? "bad" : tag.tone === "skip" ? "off" : "info",
    tag: tag.text,
  };
}

/** The screens that draw each kind of thing's own page in Console and City, by its route. */
const thingPages: Record<string, ComponentType> = {
  service: screenOf(consoleLook, routeById("service")),
  host: screenOf(consoleLook, routeById("host")),
  database: screenOf(consoleLook, routeById("database")),
  container: screenOf(consoleLook, routeById("container")),
  check: screenOf(consoleLook, routeById("uptime-check")),
};

/**
 * Console's incident (ADR 0026), in the shape of a thing's page (ADR 0058): its row with Acknowledge and the runbook,
 * its strip of Now, the things in it with the likely cause first, and Timeline, and the one part the address opens
 * under the strip. Now says what spreads where in one sentence, with one chart and how it spreads; Advanced adds the
 * figures, the failing path, every chart and log, and what to check. A thing opens the area its alert is about, drawn
 * by the thing's own page. Console and City share it. A message's link (`?act=acknowledge` or `?act=ignore`) asks
 * its one question above the row (ADR 0064).
 */
export function ConsoleIncident() {
  const navigate = useNavigate();
  const [viewMode] = useViewMode();
  const { id = "", part, name } = useParams();
  const view = useIncident(id);
  const mayAcknowledge = useMayAcknowledge();
  useAssistantPage(incidentAssistant, view.details ?? null, null);
  const details = view.details;
  const summary = view.summary;

  if (view.notFound) {
    return (
      <main className="cn-screen in">
        <ScreenBar trail={[{ label: "Incidents", to: "/incidents" }, { label: "Not found" }]} />
        <p className="cn-empty">This incident does not exist, or it was deleted with its alerts after 90 days.</p>
      </main>
    );
  }

  if (!details) {
    return (
      <main className="cn-screen in">
        <ScreenBar trail={[{ label: "Incidents", to: "/incidents" }, { label: "…" }]} />
        {view.error ? (
          <p className="cn-empty">Could not read the incident: {view.error}</p>
        ) : (
          <BusyBox message="Reading the incident…" />
        )}
      </main>
    );
  }

  const { incident } = details;
  const open = openIncidentPart(summary, part, name);
  const cause = summary?.things[0];
  const runbook =
    details.runbooks.find((one) => one.rule === cause?.rule) ??
    details.runbooks.find((one) => one.rule === details.figures.leading.rule) ??
    details.runbooks[0] ??
    null;
  const trail: Crumb[] = [
    { label: "Incidents", to: "/incidents" },
    open.kind === "now" ? { label: incident.key } : { label: incident.key, to: incidentPath(id) },
    ...(open.kind === "thing" ? [{ label: open.thing.label }] : []),
    ...(open.kind === "timeline" ? [{ label: "Timeline" }] : []),
  ];

  return (
    <main className="cn-screen in" data-view={viewMode}>
      <ScreenBar trail={trail} view />
      <IncidentActConfirm incident={incident} mayAct={mayAcknowledge} act={view.act} />
      <div className="as-part-frame" data-assistant-part="row">
        <IncidentRow
          incident={incident}
          openSeconds={details.figures.durationSeconds}
          summary={summary}
          runbook={runbook}
          mayAcknowledge={mayAcknowledge}
          saving={view.saving}
          onAcknowledge={view.setAcknowledged}
        />
      </div>
      {view.error && (
        <p className="cn-error" role="alert">
          {view.error}
        </p>
      )}
      <div className="as-part-frame" data-assistant-part="strip">
        <IncidentStrip id={id} summary={summary} open={open} />
      </div>

      {open.kind === "now" && (
        <NowPart details={details} summary={summary} context={view.context} navigate={navigate} />
      )}
      {open.kind === "thing" && <ThingPart thing={open.thing} summary={summary} />}
      {open.kind === "timeline" && <TimelinePart details={details} summary={summary} context={view.context} />}
    </main>
  );
}

/**
 * Now: the sentence, the chart of the things together, how it spreads, and how to fix its likely cause; Advanced adds
 * the figures, the failing path, every chart and log of the things, and what to check for each rule.
 */
function NowPart({
  details,
  summary,
  context,
  navigate,
}: {
  details: IncidentDetails;
  summary: IncidentSummary | null;
  context: IncidentContext | null;
  navigate: NavigateFunction;
}) {
  const { incident, figures } = details;
  const leading = details.alerts.find((alert) => alert.id === figures.leading.alertId) ?? details.alerts[0];
  const ongoing = incident.state !== "resolved";

  return (
    <>
      <div className="as-part-frame" data-assistant-part="now">
        {summary ? <IncidentNow summary={summary} context={context} /> : <BusyBox message="Reading what is in it…" />}
      </div>

      <div className="as-part-frame" data-assistant-part="fix">
        <HowToFix details={details} summary={summary} />
      </div>

      <section className="sq-figures in-figures advanced-only" aria-label="Figures" data-assistant-part="figures">
        <SqlFigure
          label="First detected"
          value={formatClock(figures.firstDetectedAt)}
          detail={`${timeWords(figures.durationSeconds)} ${ongoing ? "ago" : "long"}`}
          help="When the first alert of the incident opened, and how long the incident has lasted."
        />
        {leading && (
          <SqlFigure
            label={ruleName(figures.leading.rule)}
            value={formatMeasure(figures.leading.rule, figures.leading.value)}
            detail={`threshold ${formatThreshold(figures.leading.rule, figures.leading.threshold)} · peak ${formatMeasure(figures.leading.rule, figures.leading.peak)}`}
            tone={incident.severity === "Critical" && ongoing ? "bad" : ongoing ? "warn" : undefined}
            help="The measure of the incident's leading alert now, against the threshold it crossed, and its worst value. Open it for what it means and how to fix it."
            onOpen={() => void navigate(alertFixPath(figures.leading.alertId))}
          />
        )}
        <SqlFigure
          label="Affected"
          value={incident.blocks[0]?.name ?? "—"}
          detail={figures.affectedBlocks > 1 ? `and ${figures.affectedBlocks - 1} more` : incident.blocks[0]?.kind}
          help="The blocks the incident's alerts are about: services, hosts, containers, and database servers."
          onOpen={incident.blocks[0] ? () => void navigate(blockLink(incident.blocks[0] as AlertBlock).to) : undefined}
        />
        <SqlFigure
          label="Alerts"
          value={incident.alertCount}
          detail={`${details.alerts.filter((alert) => alert.resolvedAt === null).length} still open`}
          help="Alerts grouped into this incident because they hit related blocks within minutes of each other. Timeline lists every one."
          onOpen={() => void navigate(incidentPath(incident.id, "timeline"))}
        />
        <SqlFigure
          label="Duration"
          value={timeWords(figures.durationSeconds)}
          detail={ongoing ? "and counting" : `resolved ${formatClock(incident.resolvedAt ?? incident.openedAt)}`}
          help="From the first alert opening to the last one resolving, or to now."
        />
        <SqlFigure
          label="Notified"
          value={
            new Set(
              [...details.timeline.flatMap((moment) => moment.deliveries), ...details.messages]
                .filter((one) => one.state !== "Skipped")
                .map((one) => one.channelName),
            ).size
          }
          detail="channels told"
          help="The notification channels told about the incident or its alerts. Messages not sent because nothing needed them do not count. Timeline shows each message."
          onOpen={() => void navigate(incidentPath(incident.id, "timeline"))}
        />
      </section>

      <div className="sq-row sq-row-main advanced-only" data-assistant-part="checks">
        <PathAndException context={context} />
        <Investigation details={details} context={context} />
      </div>

      {context && context.charts.length > 0 && (
        <div className="in-charts advanced-only">
          {context.charts.map((chart, index) => (
            <ChartCard key={index} chart={chart} />
          ))}
        </div>
      )}

      <div className="advanced-only" data-assistant-part="logs">
        <Logs context={context} />
      </div>
    </>
  );
}

/**
 * The address a thing's own page reads, opened at the area its alert is about.
 *
 * @param thing - The thing, as its id names it.
 * @param area - The area its alert is about; `now` opens the page's first area.
 * @returns The parts of the address, by the names of the page's route.
 */
function pageParams(thing: ThingRef, area: string): Params<string> {
  const opened = area === "now" ? undefined : area;

  switch (thing.kind) {
    case "service":
      return { service: thing.name, area: opened, environment: thing.environment || undefined };
    case "database": {
      const [engine = "", ...server] = thing.name.split(" ");

      return { engine, server: server.join(" "), area: opened };
    }
    case "container": {
      // A container's id names it with its host; the server gives one without its host no page.
      const slash = thing.name.indexOf("/");

      return slash > 0
        ? { host: thing.name.slice(0, slash), name: thing.name.slice(slash + 1), area: opened }
        : { name: thing.name, area: opened };
    }
    case "check":
      return { id: thing.name, area: opened };
    default:
      return { host: thing.name, area: opened };
  }
}

/**
 * A thing opened under the strip (ADR 0058): the area its alert is about, drawn by the thing's own page, so it reads as
 * it does there, with that page one click further, in the thing's environment and the incident's time.
 *
 * @param props.thing - The thing.
 * @param props.summary - The incident's summary, whose time a resolved incident's links carry.
 */
function ThingPart({ thing, summary }: { thing: IncidentThing; summary: IncidentSummary | null }) {
  const [params] = useSearchParams();
  const titleId = useId();
  const ref = thing.id ? readThingId(thing.id) : null;
  const Page = ref && thing.opens ? thingPages[thing.kind] : undefined;
  const page = ref ? thingAddress(ref, thing.area === "now" ? undefined : thing.area) : null;
  const tone = thing.health === "Critical" ? "bad" : thing.health === "Warning" ? "warn" : "ok";
  const area = areaLabel(thing.area);

  return (
    <section className="inc-thing" aria-labelledby={titleId} data-assistant-part="opened">
      <header className="inc-thing-head">
        <span className={`inc-chip ${tone}`}>{area}</span>
        <div>
          <h2 id={titleId}>{thingHeadline(thing)}</h2>
          <p className="inc-muted">
            {thing.label}&apos;s {area} area, as on its own page{thing.cause ? " · the likely cause" : ""}{" "}
            <HelpTip label={`${thing.label} in the incident`}>
              The area of {thing.label}&apos;s page its alert is about, drawn as its own page draws it, with the same
              range. Its page holds every area; The alert says what the alert means and how to fix it.
            </HelpTip>
          </p>
        </div>
        <div className="inc-thing-links">
          {Page && page && (
            <Link className="inc-button primary" to={carryTime(page, incidentTime(summary, params))}>
              {thing.label}&apos;s page ›
            </Link>
          )}
          <Link className="inc-button" to={alertFixPath(thing.alertId)}>
            The alert ›
          </Link>
        </div>
      </header>
      {Page && ref ? (
        <div className="inc-thing-page">
          <Embedded key={thingKey(thing)} params={pageParams(ref, thing.area)}>
            <Suspense fallback={<BusyBox message={`Opening ${thing.label}…`} />}>
              <Page />
            </Suspense>
          </Embedded>
        </div>
      ) : (
        <p className="inc-muted">
          {!ref || thing.opens
            ? `${thing.label} has no page of its own; its alert says what happened and how to fix it.`
            : `Your teams do not let you see ${thing.label}; its alert says what happened and how to fix it.`}
        </p>
      )}
    </section>
  );
}

/** Timeline: the short story in Simple; Advanced adds every moment, notification, signal, and alert. */
function TimelinePart({
  details,
  summary,
  context,
}: {
  details: IncidentDetails;
  summary: IncidentSummary | null;
  context: IncidentContext | null;
}) {
  return (
    <>
      <div className="as-part-frame" data-assistant-part="opened">
        {summary ? <IncidentTimelineShort summary={summary} /> : <BusyBox message="Reading what happened…" />}
      </div>
      <div className="sq-row sq-row-main advanced-only">
        <Timeline details={details} context={context} />
        <EveryAlert details={details} />
      </div>
    </>
  );
}

/** Every alert of the incident, each opening its own page with what it means and how to fix it. */
function EveryAlert({ details }: { details: IncidentDetails }) {
  return (
    <section className="cn-card" aria-labelledby="in-alerts">
      <header>
        <h2 id="in-alerts">Every alert</h2>
        <HelpTip label="Every alert">
          The alerts grouped into the incident, in the order they opened. Each opens with what it means and how to fix
          it.
        </HelpTip>
        <span className="cn-meta">{details.alerts.length}</span>
      </header>
      <ol className="in-alerts">
        {details.alerts.map((alert) => (
          <li key={alert.id}>
            <span className="mono">{formatClock(alert.openedAt)}</span>
            <Link to={alertFixPath(alert.id)}>
              {alertTitle(alert.rule, alert.block, alert.value, alert.resolvedAt !== null)}
            </Link>
            <span className={`cn-pill ${alert.resolvedAt !== null ? "ok" : levelTone(alert.severity)}`}>
              {alert.resolvedAt !== null ? "Resolved" : alert.severity}
            </span>
          </li>
        ))}
      </ol>
    </section>
  );
}

/** The execution path that failed, and the exception behind it. */
function PathAndException({ context }: { context: IncidentContext | null }) {
  const path = context?.executionPath ?? null;
  const exception = context?.exception ?? null;

  return (
    <section className="cn-card" aria-labelledby="in-path">
      <header>
        <h2 id="in-path">Execution path</h2>
        <HelpTip label="Execution path">
          The steps of a failing trace&apos;s critical path, or of the failing job run, in the order they ran, with how
          long each took and how it ended. The exception below is what the failing step threw.
        </HelpTip>
        {path?.traceId && (
          <Link className="cn-meta" to={`/traces/${path.traceId}`}>
            Open the trace →
          </Link>
        )}
      </header>
      <div className="sq-pad">
        {!context ? (
          <p className="sq-muted">Reading what surrounds the incident…</p>
        ) : !path || path.steps.length === 0 ? (
          <p className="sq-muted">No trace or job run of the window shows the failing path.</p>
        ) : (
          // One row per step down a rail, however many there are: a row of equal columns left a long path a few
          // pixels a step, and its names and exceptions ran into each other (VEY-178).
          <ol className="in-path">
            {path.steps.map((step, index) => (
              <li key={index} className={step.status === "error" ? "bad" : step.status === "ok" ? "ok" : undefined}>
                <b title={step.name}>
                  {step.status === "error" ? "× " : step.status === "ok" ? "✓ " : ""}
                  {step.name}
                </b>
                <span className="in-path-took">{step.durationMs === null ? "" : stepWords(step.durationMs)}</span>
                {step.detail && (
                  <span className="in-path-detail">
                    <SensitiveText value={step.detail} />
                  </span>
                )}
                {step.service && <small>{step.service}</small>}
              </li>
            ))}
          </ol>
        )}
        {exception && (
          <>
            <h3 className="cn-section">Observed exception</h3>
            <pre className="cn-code">
              {exception.type && <span className="cn-code-bad">{exception.type}</span>}
              {exception.type ? ": " : ""}
              <SensitiveText value={exception.message} />
              {exception.stackTrace && !isHidden(exception.stackTrace) ? `\n${exception.stackTrace}` : ""}
            </pre>
          </>
        )}
      </div>
    </section>
  );
}

/** The incident's own moments and those of other signals, in one timeline. */
function Timeline({ details, context }: { details: IncidentDetails; context: IncidentContext | null }) {
  const moments: Moment[] = [
    ...details.timeline.flatMap((moment): Moment[] => {
      const title = momentWords(moment);
      const subject =
        moment.rule && moment.block
          ? alertTitle(moment.rule, moment.block, moment.value ?? 0, moment.kind === "resolved")
          : "";
      const own: Moment = {
        at: moment.at,
        title,
        detail: moment.actor ? `by ${moment.actor}` : subject,
        tone:
          moment.kind === "resolved" || moment.kind === "acknowledged"
            ? "ok"
            : moment.severity === "Critical"
              ? "bad"
              : moment.kind === "unacknowledged" || moment.severity === "Advice"
                ? "info"
                : "warn",
        tag: moment.kind === "acknowledged" ? "Ack" : (moment.severity ?? "Info"),
      };
      const told = moment.deliveries.map((delivery) =>
        messageMoment(
          delivery,
          delivery.state === "Sent"
            ? "Notification sent"
            : delivery.state === "Skipped"
              ? "Notification not sent"
              : "Notification not sent yet",
          moment.at,
        ),
      );

      return [own, ...told];
    }),
    // The incident's own messages, to channels set to one message per incident (ADR 0064).
    ...details.messages.map((message) =>
      messageMoment(message, message.notice ? noticeWords(message.notice) : "Message", details.incident.openedAt),
    ),
    ...(context?.timeline ?? []).map((signal): Moment => ({
      at: signal.at,
      title: signal.title,
      detail: isHidden(signal.detail) ? (
        <>
          {subjectLabel(signal.block)} · <HiddenValue />
        </>
      ) : (
        [signal.block.name, signal.detail].filter(Boolean).join(" · ")
      ),
      tone: signal.kind === "config-change" ? "info" : "warn",
      tag:
        signal.kind === "job-failed"
          ? "Job"
          : signal.kind === "config-change"
            ? "Change"
            : signal.kind === "deadlock"
              ? "Deadlock"
              : "Error",
    })),
  ].sort((a, b) => Date.parse(a.at) - Date.parse(b.at));

  return (
    <section id="in-timeline-card" className="cn-card" aria-labelledby="in-timeline" tabIndex={-1}>
      <header>
        <h2 id="in-timeline">Incident timeline</h2>
        <HelpTip label="Incident timeline">
          The alerts of the incident opening, worsening, and resolving, the messages to channels with when each went or
          is due, who acknowledged it, and what else happened on the affected blocks: failed jobs, configuration
          changes, deadlocks, and the first error of each service. A message marked not sent was not needed any more,
          for example because the incident resolved within the channel&apos;s wait.
        </HelpTip>
      </header>
      <ol className="in-timeline">
        {moments.map((moment, index) => (
          <li key={index}>
            <span className="mono">{formatClock(moment.at)}</span>
            <i className={moment.tone} aria-hidden="true" />
            <div>
              <b>{moment.title}</b>
              {moment.detail && <small>{moment.detail}</small>}
            </div>
            <span className={`cn-pill ${moment.tone}`}>{moment.tag}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}

/** One chart of an affected block. */
function ChartCard({ chart }: { chart: IncidentChart }) {
  const format = (value: number) =>
    chart.unit === "ratio"
      ? `${(value * 100).toFixed(1)}%`
      : chart.unit === "percent"
        ? `${Math.round(value)}%`
        : chart.unit === "ms"
          ? `${Math.round(value)} ms`
          : chart.unit === "bytes"
            ? formatBytes(value)
            : Math.round(value).toLocaleString("en");
  const colors = ["var(--accent)", "var(--info-fg)", "var(--warning-fg)", "var(--error-fg)"];

  return (
    <section className="cn-card" aria-label={`${chart.title}, ${subjectLabel(chart.block)}`}>
      <header>
        <h2>{chart.title}</h2>
        <HelpTip label={chart.title}>
          {chart.title} of {subjectLabel(chart.block)} around the incident, from 30 minutes before it opened.
        </HelpTip>
        <span className="cn-meta">{subjectLabel(chart.block)}</span>
      </header>
      <div className="sq-chart">
        <LineChart
          title={`${chart.title}, ${subjectLabel(chart.block)}`}
          format={format}
          height={170}
          series={chart.lines.map((line, index) => ({
            line,
            color: colors[index] ?? "var(--faint)",
            filled: index === 0,
          }))}
        />
      </div>
    </section>
  );
}

/** Warnings and errors from the affected blocks around the incident. */
function Logs({ context }: { context: IncidentContext | null }) {
  const [params] = useSearchParams();
  const logs = context?.logs;

  return (
    <section className="cn-card" aria-labelledby="in-logs">
      <header>
        <h2 id="in-logs">Correlated logs</h2>
        <HelpTip label="Correlated logs">
          Warnings and errors from the affected blocks, from 30 minutes before the incident opened until it resolved,
          newest first. The server picks them.
        </HelpTip>
        {logs && (
          <span className="cn-meta">
            {logs.items.length}
            {logs.total !== null ? ` of ${logs.total.toLocaleString("en")}` : ""} warnings and errors
          </span>
        )}
      </header>
      {!logs ? (
        <p className="cn-empty">Reading the logs…</p>
      ) : logs.items.length === 0 ? (
        <p className="cn-empty">No warning or error from the affected blocks in the window.</p>
      ) : (
        <div className="cn-table-scroll">
          <table className="cn-table">
            <thead>
              <tr>
                <th scope="col">Time</th>
                <th scope="col">Level</th>
                <th scope="col">Service</th>
                <th scope="col">Message</th>
                <th scope="col" className="wide">
                  Trace
                </th>
              </tr>
            </thead>
            <tbody>
              {logs.items.map((record) => (
                <tr key={record.id}>
                  <td className="mono">{formatTime(record.timestamp)}</td>
                  <td>
                    <span className={`cn-level ${record.severity.toLowerCase()}`}>{levelName[record.severity]}</span>
                  </td>
                  <td>{record.serviceName}</td>
                  <td className="in-message">
                    <SensitiveText value={record.body} />
                  </td>
                  <td className="wide mono">
                    {record.traceId ? (
                      <Link to={carryTime(`/traces/${record.traceId}`, params)}>{record.traceId.slice(0, 8)}</Link>
                    ) : (
                      "—"
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {logs && logs.query && context && (
        <footer>
          <span>From the affected blocks</span>
          <Link to={exploreWith("logs", { q: logs.query, from: context.from, to: context.to })} className="link-button">
            Open in Logs →
          </Link>
        </footer>
      )}
    </section>
  );
}

/**
 * How to fix the incident's likely cause (VEY-242): what its alert means and the first steps of its rule's guidance,
 * with its alert one click further. Simple shows it, as Simple says what needs you and how to fix it; Advanced adds
 * what to check for every alert in the investigation below. Until the summary names the cause, it is the leading alert.
 *
 * @param props.details - The incident with its alerts.
 * @param props.summary - Its summary, which names the likely cause; null until read.
 */
function HowToFix({ details, summary }: { details: IncidentDetails; summary: IncidentSummary | null }) {
  const alertId = summary?.things[0]?.alertId ?? details.figures.leading.alertId;
  const alert = details.alerts.find((one) => one.id === alertId);
  const guidance = alert ? ruleGuidance(alert) : null;

  if (!alert || !guidance) {
    return null;
  }

  return (
    <section className="cn-card" aria-labelledby="in-how-to-fix">
      <header>
        <h2 id="in-how-to-fix">How to fix it</h2>
        <HelpTip label="How to fix it">
          What the alert of the likely cause means and what to do first, from its rule&apos;s own guidance. Fixing the
          cause usually ends the rest of the incident. Its alert says more.
        </HelpTip>
        <span className="cn-meta">{subjectLabel(alert.block)}</span>
      </header>
      <div className="sq-pad in-guidance">
        <b>{ruleName(alert.rule)}</b>
        <small>{guidance.meaning}</small>
        <FixSteps steps={guidance.steps.slice(0, 4)} />
      </div>
      <footer>
        <Link className="link-button" to={alertFixPath(alert.id)}>
          Everything about this alert →
        </Link>
      </footer>
    </section>
  );
}

/** What to check, from the rules' guidance, and the affected components with their state. */
function Investigation({ details, context }: { details: IncidentDetails; context: IncidentContext | null }) {
  const fix = useRef<HTMLElement>(null);
  // "How to fix" at the top points here; the section scrolls into view and pulses (VEY-83).
  useHashPulse("fix", fix, true);
  const seen = new Set<string>();
  const guided = details.alerts.filter((alert) => {
    const key = `${alert.rule}#${alert.block.id}`;

    if (seen.has(key)) {
      return false;
    }

    seen.add(key);

    return true;
  });

  return (
    <section ref={fix} className="cn-card" id="in-investigation" aria-labelledby="in-investigation-title" tabIndex={-1}>
      <header>
        <h2 id="in-investigation-title">Investigation context</h2>
        <HelpTip label="Investigation context">
          What each alert of the incident usually means and what to check, from the rule&apos;s own guidance. They are
          possible causes, not findings: Veyra has not confirmed them.
        </HelpTip>
      </header>
      <div className="sq-pad">
        <p className="sq-muted sq-small">Possible causes · not confirmed</p>
        {guided.map((alert) => {
          const guidance = ruleGuidance(alert);

          return guidance ? (
            <div key={alert.id} className="in-guidance">
              <b>{ruleName(alert.rule)}</b>
              <small>{guidance.meaning}</small>
              <FixSteps steps={guidance.steps.slice(0, 4)} />
            </div>
          ) : null;
        })}
        <h3 className="cn-section advanced-only">Affected components</h3>
        {!context ? (
          <p className="sq-muted">Reading…</p>
        ) : (
          <dl className="in-components advanced-only">
            {context.components.map((component) => (
              <div key={component.block.id}>
                <dt>
                  <Link to={blockLink(component.block).to}>{subjectLabel(component.block)}</Link>
                  <small>
                    {component.block.kind}
                    {component.relation === "host"
                      ? " · its host"
                      : component.relation === "runs-on-host"
                        ? " · runs on the host"
                        : ""}
                  </small>
                </dt>
                <dd>
                  <span
                    className={
                      component.inIncident && component.health === "critical"
                        ? "cn-pill bad"
                        : component.inIncident || component.health === "warning"
                          ? "cn-pill warn"
                          : component.health === "silent"
                            ? "cn-pill off"
                            : "cn-pill ok"
                    }
                  >
                    {component.inIncident
                      ? component.health === "critical"
                        ? "Failing"
                        : "Investigate"
                      : component.health === "silent"
                        ? "Silent"
                        : component.health === "ok"
                          ? "Online"
                          : "Warning"}
                  </span>
                </dd>
              </div>
            ))}
          </dl>
        )}
      </div>
    </section>
  );
}
