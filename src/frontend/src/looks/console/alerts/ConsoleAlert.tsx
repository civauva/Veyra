import { Fragment, useRef } from "react";
import { Link, useParams, useSearchParams } from "react-router";

import {
  AffectedTable,
  ContextLogTable,
  DiskBars,
  RouteTable,
  ServerErrorTable,
  TopErrorBars,
} from "../../../alerts/AlertBreakdowns";

import { useAssistantPage } from "../../../assistant";
import { IgnoreMenu } from "../../../alerts/IgnoreMenu";
import { alertFigures, alertState, blockLink, jobLink } from "../../../alerts/alertFigures";
import { levelThresholds, levelTone } from "../../../alerts/alertLevels";
import { AlertOutsideRange } from "../../../alerts/AlertOutsideRange";
import {
  deliveryAt,
  deliveryNote,
  deliveryTag,
  eventTitle,
  formatDuration,
  headline,
  isErrorRate,
} from "../../../alerts/alertFormat";
import { exploreLogs } from "../../../alerts/alertLeads";
import { DiskChart } from "../../../alerts/DiskChart";
import { ErrorRateChart } from "../../../alerts/ErrorRateChart";
import { LatencyChart } from "../../../alerts/LatencyChart";
import { LogRuleChart } from "../../../alerts/LogRuleChart";
import { comparisonWords, formatLines, isLogRule } from "../../../alerts/logRules";
import { MemorySeen } from "../../../alerts/MemorySeen";
import { SilenceSeen, silenceHelp } from "../../../alerts/SilenceSeen";
import { memoryHelp } from "../../../alerts/memoryWords";
import { headlineParts } from "../../../alerts/headlineParts";
import { isFlagRule } from "../../../alerts/ruleCatalog";
import { ruleGuidance } from "../../../alerts/ruleGuidance";
import { rulePath, ruleSettingsPath } from "../../../alerts/rulePath";
import { formatMeasure, formatThreshold, ruleName, spokenName, subjectLabel } from "../../../alerts/ruleWords";
import { useAlertContext } from "../../../alerts/useAlertContext";
import { useAlertDetails } from "../../../alerts/useAlertDetails";
import "../../../alerts/alert.css";
import type { AlertContext, AlertDetails } from "../../../api/types";
import { formatClock, formatCount } from "../../../logs/format";
import { isAdmin } from "../../../session/access";
import { useSession } from "../../../session/useSession";
import { carryTime } from "../../../time/carryTime";
import { FixSteps } from "../../../ui/FixSteps";
import { HelpTip } from "../../../ui/HelpTip";
import { ScreenBar } from "../../../ui/ScreenBar";
import { BlockArt } from "../../../ui/BlockArt";
import { useHashPulse } from "../../../ui/useHashPulse";
import { useViewMode } from "../../../ui/ViewToggle";
import { ConsoleIcon, type ConsoleIconName } from "../ConsoleIcon";
import { SubjectTitle } from "../SubjectTitle";
import { SqlFigure } from "../database/sqlParts";
import "../traces/consoleTraces.css";
import { alertAssistant } from "./ConsoleAlert.assistant";
import "./consoleAlert.css";

/** The picture of each kind of block. */
const blockIcons: Record<AlertDetails["block"]["kind"], ConsoleIconName> = {
  service: "services",
  host: "hosts",
  database: "database",
  container: "container",
  check: "activity",
};

/** How each kind of block is named before its name. */
const kindWords: Record<AlertDetails["block"]["kind"], string> = {
  service: "Service",
  host: "Host",
  database: "Database",
  container: "Container",
  check: "Uptime check",
};

/**
 * Console's alert (VEY-79, ADR 0029): the alert's head with its facts and the ways onward, the figures and the chart of
 * its kind, what it means and how to fix it, the logs around it and the blocks it touches (from the alert's context),
 * its timeline, and its rule. Nothing is painted behind the shell: Console has no weather. The timeline and the
 * breakdowns are in the Advanced view, as on every look.
 */
export function ConsoleAlert() {
  const { id = "" } = useParams();
  const { alert, notFound, error } = useAlertDetails(id);

  if (!alert) {
    return (
      <main className="cn-screen sq al">
        <ScreenBar trail={[{ label: "Alerts", to: "/alerts" }, { label: "Alert" }]} view />
        <p className={error ? "cn-error" : "cn-empty"} role={error ? "alert" : undefined}>
          {notFound
            ? "There is no such alert. Resolved alerts are kept for 90 days, so it may have been older than that."
            : error
              ? `The alert could not be read: ${error}`
              : "Reading the alert…"}
        </p>
      </main>
    );
  }

  return <AlertView alert={alert} error={error} />;
}

/** The alert once it arrived. */
function AlertView({ alert, error }: { alert: AlertDetails; error: string | null }) {
  const [mode] = useViewMode();
  const advanced = mode === "advanced";
  const { state } = useSession();
  const admin = state.status === "signedIn" && isAdmin(state.session);
  const context = useAlertContext(alert.id, alert.resolvedAt !== null);
  const pill = alertState(alert);
  const block = blockLink(alert.block);
  const job = jobLink(alert);
  const told = alert.told.map((channel) => channel.name);
  const opened = Date.parse(alert.openedAt);
  const open = alert.resolvedAt === null;
  const [params] = useSearchParams();
  const thing = carryTime(block.to, params);
  useAssistantPage(alertAssistant, alert, null);

  return (
    <main className="cn-screen sq al" data-view={mode}>
      <ScreenBar
        trail={[
          { label: "Alerts", to: "/alerts" },
          { label: `${subjectLabel(alert.block)} · ${ruleName(alert.rule)}` },
        ]}
        view
      />
      <div className="sq-head" data-assistant-part="head">
        <BlockArt kind="alert" tone={pill.tone === "off" || pill.tone === "advice" ? "ok" : pill.tone} size="medium" />
        <div className="tr-head-text">
          <SubjectTitle
            parts={headlineParts(headline(alert), alert.block)}
            to={thing}
            resolved={!open}
            open={{ words: pill.words, tone: levelTone(alert.severity) }}
          />
          <p className="sq-facts tr-facts advanced-only">
            <span>
              Rule: <Link to={rulePath(alert.rule)}>{ruleName(alert.rule)}</Link>
            </span>
            <span>
              Opened {formatClock(alert.openedAt)},{" "}
              {open
                ? `${formatDuration(Date.parse(alert.updatedAt) - opened)} ago`
                : `resolved ${formatClock(alert.resolvedAt ?? alert.updatedAt)}`}
            </span>
            <span>
              {alert.block.kind === "database"
                ? subjectLabel(alert.block)
                : `${kindWords[alert.block.kind]} ${subjectLabel(alert.block)}`}
            </span>
            <span>{told.length === 0 ? "No channel told" : `Told ${told.join(", ")}`}</span>
          </p>
        </div>
        <div className="cn-head-actions tr-actions">
          {open && (
            <IgnoreMenu
              line={{ rule: alert.rule, kind: alert.block.kind, name: alert.block.name, part: alert.block.part }}
            />
          )}
          {job && (
            <Link className="cn-button" to={job.to}>
              <ConsoleIcon name="jobs" />
              {job.label}
            </Link>
          )}
          <Link className="cn-button" to={thing}>
            <ConsoleIcon name={blockIcons[alert.block.kind]} />
            {block.label}
          </Link>
          {alert.incidentId && (
            <Link className="cn-button advanced-only" to={`/incidents/${encodeURIComponent(alert.incidentId)}`}>
              <ConsoleIcon name="incidents" />
              {alert.incidentKey ? `Incident ${alert.incidentKey}` : "Its incident"}
            </Link>
          )}
          {isLogRule(alert.rule) ? (
            <Link className="cn-button advanced-only" to={rulePath(alert.rule)}>
              <ConsoleIcon name="settings" />
              The rule
            </Link>
          ) : (
            admin && (
              <Link className="cn-button" to={ruleSettingsPath(alert.rule)}>
                <ConsoleIcon name="settings" />
                Rule settings
              </Link>
            )
          )}
        </div>
      </div>

      {error && (
        <p className="cn-error" role="alert">
          Could not refresh: {error}. Showing the alert as of {formatClock(alert.updatedAt)}.
        </p>
      )}

      <section className="sq-figures tr-figures" aria-label="Figures" data-assistant-part="figures">
        {alertFigures(alert).map((figure) => (
          <SqlFigure
            key={figure.label}
            label={figure.label}
            value={figure.value}
            detail={figure.detail}
            tone={figure.tone}
            help={figure.help}
            advanced={figure.advanced}
          />
        ))}
      </section>

      <div className="sq-row tr-main">
        <div className="tr-side">
          <Chart alert={alert} />
          {alert.silence && (
            <section className="cn-card" aria-labelledby="al-silence">
              <header>
                <h2 id="al-silence">Why, as the agent sees it</h2>
                <HelpTip label="Why, as the agent sees it">{silenceHelp}</HelpTip>
              </header>
              <div className="sq-pad">
                <SilenceSeen silence={alert.silence} />
              </div>
            </section>
          )}
          {alert.memory && (
            <section className="cn-card" aria-labelledby="al-memory">
              <header>
                <h2 id="al-memory">What Veyra saw</h2>
                <HelpTip label="What Veyra saw">{memoryHelp}</HelpTip>
              </header>
              <div className="sq-pad">
                <MemorySeen memory={alert.memory} />
              </div>
            </section>
          )}
          <Guidance alert={alert} />
          {alert.serverErrors && alert.serverErrors.length > 0 && <ServerErrorList alert={alert} />}
          {/* Simple keeps what it is, its chart, and how to fix it; the rest is for Advanced (VEY-88). */}
          {advanced && <Logs alert={alert} context={context.data} error={context.error} />}
          {advanced && <Breakdowns alert={alert} />}
        </div>
        <div className="tr-side advanced-only" data-assistant-part="side">
          {advanced && <Timeline alert={alert} />}
          <Rule alert={alert} told={told} />
          <Affected context={context.data} />
        </div>
      </div>
    </main>
  );
}

/** The chart of the alert's measure, chosen by its kind: a disk's use and forecast, request durations, or errors. */
function Chart({ alert }: { alert: AlertDetails }) {
  if (alert.disk) {
    return (
      <section className="cn-card" aria-labelledby="al-chart" data-assistant-part="chart">
        <header>
          <h2 id="al-chart">Used space and forecast · {alert.disk.mountpoint}</h2>
          <HelpTip label="Used space and forecast">
            The disk&apos;s share in use, from a week before the alert opened to a day after it resolved, or to now. The
            forecast runs on from now at the pace of the last day, to the day the disk is full. A moment opens the
            host&apos;s resources at that time.
          </HelpTip>
        </header>
        <div className="sq-chart">
          <AlertOutsideRange alert={alert} />
          <DiskChart alert={alert} disk={alert.disk} />
        </div>
      </section>
    );
  }

  if (alert.latency) {
    return (
      <section className="cn-card" aria-labelledby="al-chart" data-assistant-part="chart">
        <header>
          <h2 id="al-chart">Request duration · {spokenName(alert.block.kind, alert.block.name)}</h2>
          <HelpTip label="Request duration">
            How long the service took to answer HTTP requests, the median and the 95th percentile, with its requests
            below, from 30 minutes before the alert opened to 10 minutes after it resolved, or to now. The rule judges
            the p95 against its levels, tinted amber from warning and red from critical. A moment opens the
            service&apos;s traces of that minute in Explore.
          </HelpTip>
        </header>
        <div className="sq-chart">
          <AlertOutsideRange alert={alert} />
          <LatencyChart alert={alert} latency={alert.latency} />
        </div>
      </section>
    );
  }

  if (alert.logRule) {
    return (
      <section className="cn-card" aria-labelledby="al-chart" data-assistant-part="chart">
        <header>
          <h2 id="al-chart">
            Lines in {Math.round(alert.windowSeconds / 60)} minutes · {alert.logRule.name}
          </h2>
          <HelpTip label="Lines of the rule">
            The lines the rule&apos;s query matched in its window, as it counted them, with the lines of each step
            below, from 30 minutes before the alert opened to 10 minutes after it resolved, or to now. The tinted zone
            starts at the rule&apos;s count. A moment opens its lines in Explore.
          </HelpTip>
        </header>
        <div className="sq-chart">
          <AlertOutsideRange alert={alert} />
          <LogRuleChart alert={alert} details={alert.logRule} />
        </div>
      </section>
    );
  }

  if (!isErrorRate(alert)) {
    return null;
  }

  return (
    <section className="cn-card" aria-labelledby="al-chart" data-assistant-part="chart">
      <header>
        <h2 id="al-chart">Error rate · {Math.round(alert.windowSeconds / 60)}-minute window</h2>
        <HelpTip label="Error rate">
          The share of the service&apos;s log records at Error or worse over the rule&apos;s window, as the rule
          measured it, with its records below. It runs from 30 minutes before the alert opened to 10 minutes after it
          resolved, or to now; the plot is tinted amber from the warning threshold and red from the critical one. A
          moment opens its errors in Explore.
        </HelpTip>
      </header>
      <div className="sq-chart">
        <AlertOutsideRange alert={alert} />
        <ErrorRateChart alert={alert} />
      </div>
    </section>
  );
}

/**
 * What the alert means and how to fix it, in the rule's own words, with scripts to copy. A link to `#fix`, such as
 * "What it means and how to fix it" on the Overview, scrolls to the steps and pulses them (VEY-83).
 */
function Guidance({ alert }: { alert: AlertDetails }) {
  const guidance = ruleGuidance(alert);
  const fix = useRef<HTMLElement>(null);
  useHashPulse("fix", fix, guidance !== null);

  if (!guidance) {
    return null;
  }

  return (
    <div className="al-guide" data-assistant-part="fix">
      <section className="cn-card" aria-labelledby="al-means">
        <header>
          <h2 id="al-means">What it means</h2>
          <HelpTip label="What it means">
            Why this alert matters: what the rule saw and what happens if it goes on. The words come from the rule.
          </HelpTip>
        </header>
        <p className="sq-pad al-meaning">{guidance.meaning}</p>
      </section>
      <section ref={fix} id="fix" className="cn-card" aria-labelledby="al-fix" tabIndex={-1}>
        <header>
          <h2 id="al-fix">How to fix</h2>
          <HelpTip label="How to fix">
            The steps to take, in order, with scripts ready to copy. Once the measure is back under the threshold, the
            alert resolves by itself.
          </HelpTip>
        </header>
        <div className="sq-pad">
          <FixSteps steps={guidance.steps} />
        </div>
      </section>
    </div>
  );
}

/** The errors a database server's error alert counted, newest first. */
function ServerErrorList({ alert }: { alert: AlertDetails }) {
  return (
    <section className="cn-card" aria-labelledby="al-server-errors">
      <header>
        <h2 id="al-server-errors">Errors counted</h2>
        <HelpTip label="Errors counted">
          The errors the rule counted on the server, newest first: SQL Server&apos;s error number, its severity, and
          what it said.
        </HelpTip>
      </header>
      <ServerErrorTable alert={alert} errors={alert.serverErrors ?? []} />
    </section>
  );
}

/** Props for {@link Logs}. */
interface LogsProps {
  /** The alert. */
  alert: AlertDetails;
  /** What surrounds it, or null before it arrives. */
  context: AlertContext | null;
  /** Why the context could not be read, or null. */
  error: string | null;
}

/** The warnings and worse of the blocks the alert touches, around it, as the server picked them. */
function Logs({ alert, context, error }: LogsProps) {
  const logs = context?.logs;

  return (
    <section className="cn-card" aria-labelledby="al-logs" data-assistant-part="logs">
      <header>
        <h2 id="al-logs">Logs around this</h2>
        <HelpTip label="Logs around this">
          Warnings and worse from the alert&apos;s block and the blocks related to it, from an hour before the alert
          opened until it closed or now, newest first. The server picks them, at most 50. A line opens the minute around
          it in Explore.
        </HelpTip>
        <span className="cn-meta">{subjectLabel(alert.block)} · from an hour before</span>
      </header>
      {!logs || !context ? (
        <p className={error ? "cn-error sq-pad" : "cn-empty"}>
          {error ? `Could not read the logs: ${error}` : "Reading the logs…"}
        </p>
      ) : logs.items.length === 0 ? (
        <p className="cn-empty">No warning or error from these blocks around the alert.</p>
      ) : (
        <ContextLogTable context={context} />
      )}
      {logs && context && logs.items.length > 0 && (
        <footer>
          <span>
            {formatCount(logs.items.length)}
            {logs.total !== null ? ` of ${formatCount(logs.total)}` : ""}
          </span>
          {logs.query && (
            <Link className="link-button" to={exploreLogs(logs.query, { from: context.from, to: context.to })}>
              Open in Explore →
            </Link>
          )}
        </footer>
      )}
    </section>
  );
}

/**
 * What is behind the alert, by kind: the most frequent errors, the slowest routes, or the host's disks. For an agent
 * losing telemetry, the lines its agent wrote, which say why (ADR 0032), so no one has to read the agent's log.
 */
function Breakdowns({ alert }: { alert: AlertDetails }) {
  const agent = alert.rule === "agent-loss";
  const linesTitle = agent ? "What the agent wrote" : "Most frequent errors";

  return (
    <>
      {alert.topErrors.length > 0 && (
        <section className="cn-card" aria-labelledby="al-top-errors">
          <header>
            <h2 id="al-top-errors">{linesTitle}</h2>
            <HelpTip label={linesTitle}>
              {agent
                ? "The warnings the Veyra agent on this host wrote while it lost telemetry, most frequent first. They " +
                  "say whether it ran out of memory or could not send; How to fix says what to do about each. A bar " +
                  "opens those lines in Explore."
                : "The error messages the service logged most while the alert was open, with how many records have " +
                  "each and when the last one came. A bar opens those records in Explore."}
            </HelpTip>
          </header>
          <div className="sq-pad">
            <TopErrorBars alert={alert} />
          </div>
        </section>
      )}
      {alert.latency && alert.latency.routes.length > 0 && (
        <section className="cn-card" aria-labelledby="al-routes">
          <header>
            <h2 id="al-routes">Slowest routes</h2>
            <HelpTip label="Slowest routes">
              The service&apos;s routes while the alert was open, slowest first as the server ranked them: requests per
              second, their 95th percentile, and the share answered with a 5xx status. A row opens the route.
            </HelpTip>
          </header>
          <RouteTable alert={alert} latency={alert.latency} />
        </section>
      )}
      {alert.disk && alert.disk.disks.length > 0 && (
        <section className="cn-card" aria-labelledby="al-disks">
          <header>
            <h2 id="al-disks">The host&apos;s disks</h2>
            <HelpTip label="The host's disks">
              Every disk of the host now, fullest first as the server sent them, and when each is full at the pace of
              its last day. A bar opens the host&apos;s resources.
            </HelpTip>
          </header>
          <div className="sq-pad">
            <DiskBars alert={alert} disk={alert.disk} />
          </div>
        </section>
      )}
    </>
  );
}

/** Every change of the alert, oldest first as the server sent them, and the messages each sent. */
function Timeline({ alert }: { alert: AlertDetails }) {
  return (
    <section className="cn-card" aria-labelledby="al-timeline">
      <header>
        <h2 id="al-timeline">Timeline</h2>
        <HelpTip label="Timeline">
          Every change of the alert, oldest first: when it opened, rose or eased between advice, warning, and critical,
          and resolved, and under each the messages sent to channels and whether they went through.
        </HelpTip>
      </header>
      <ol className="in-timeline">
        {alert.events.flatMap((event) => [
          <li key={`${event.kind}-${event.at}`}>
            <span className="mono">{formatClock(event.at)}</span>
            <i
              className={
                event.kind === "Resolved" ? "ok" : event.kind === "Ignored" ? "off" : levelTone(event.severity)
              }
              aria-hidden="true"
            />
            <div>
              <b>{eventTitle(event)}</b>
              <small>{formatMeasure(alert.rule, event.value)}</small>
            </div>
            <span
              className={
                event.kind === "Resolved"
                  ? "cn-pill ok"
                  : event.kind === "Ignored"
                    ? "cn-pill off"
                    : `cn-pill ${levelTone(event.severity)}`
              }
            >
              {event.kind === "Resolved" || event.kind === "Ignored" ? event.kind : event.severity}
            </span>
          </li>,
          ...event.deliveries.map((delivery) => {
            const tag = deliveryTag(delivery);
            const note = deliveryNote(delivery);

            return (
              <li key={`${event.kind}-${event.at}-${delivery.channelId}`}>
                <span className="mono">{formatClock(deliveryAt(delivery, event.at))}</span>
                <i className={tag.tone === "bad" ? "bad" : "info"} aria-hidden="true" />
                <div>
                  <b>
                    {delivery.channelKind === "Email" ? "Email" : "Webhook"} to {delivery.channelName}
                  </b>
                  {note && <small>{note}</small>}
                </div>
                <span className={tag.tone === "bad" ? "cn-pill bad" : tag.tone === "ok" ? "cn-pill ok" : "cn-pill off"}>
                  {tag.text}
                </span>
              </li>
            );
          }),
        ])}
      </ol>
    </section>
  );
}

/** The rule behind the alert, as this installation sets it. */
function Rule({ alert, told }: { alert: AlertDetails; told: string[] }) {
  return (
    <section className="cn-card" aria-labelledby="al-rule">
      <header>
        <h2 id="al-rule">Rule</h2>
        <HelpTip label="Rule">
          The rule that raised the alert, with its advice, warning, and critical levels as this installation sets them,
          how far back it looks, and the channels it told.
        </HelpTip>
      </header>
      <dl className="sq-pad tr-kv">
        <dt>Rule</dt>
        <dd>
          <Link to={rulePath(alert.rule)}>{ruleName(alert.rule)}</Link>
        </dd>
        {isFlagRule(alert.rule) ? (
          // A yes-or-no rule has one condition, not levels (VEY-88).
          <>
            <dt>Raised when</dt>
            <dd>{formatMeasure(alert.rule, 1)}</dd>
          </>
        ) : (
          <>
            {levelThresholds(alert).map(({ severity, threshold }) => (
              <Fragment key={severity}>
                <dt>{severity} when</dt>
                <dd>
                  {alert.logRule
                    ? `${comparisonWords(alert.logRule)} ${formatLines(threshold)}`
                    : formatThreshold(alert.rule, threshold)}
                </dd>
              </Fragment>
            ))}
          </>
        )}
        <dt>Looks back</dt>
        <dd>{alert.windowSeconds > 0 ? formatDuration(alert.windowSeconds * 1000) : "its last reading"}</dd>
        <dt>Applies to</dt>
        <dd>
          {alert.logRule ? (
            <>
              lines matching <code>{alert.logRule.query}</code>
            </>
          ) : (
            `every ${alert.block.kind}`
          )}
        </dd>
        <dt>Notifies</dt>
        <dd>{told.length === 0 ? "no channel" : told.join(", ")}</dd>
      </dl>
      <footer>
        <span>
          {isLogRule(alert.rule) ? "Editors change it on its page" : "Admins change it in Settings → Alert rules"}
        </span>
      </footer>
    </section>
  );
}

/** The blocks the alert touches, with their state now, from the alert's context; each opens its page. */
function Affected({ context }: { context: AlertContext | null }) {
  return (
    <section className="cn-card" aria-labelledby="al-affected">
      <header>
        <h2 id="al-affected">Affected</h2>
        <HelpTip label="Affected">
          The alert&apos;s block and the blocks related to it, such as the host it runs on or the database it calls,
          each with its state now, from the open alerts. A row opens the thing&apos;s page.
        </HelpTip>
      </header>
      {!context ? <p className="cn-empty">Reading…</p> : <AffectedTable context={context} />}
    </section>
  );
}
