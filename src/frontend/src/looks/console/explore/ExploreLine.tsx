import { useState } from "react";
import { Link, useSearchParams } from "react-router";

import type { BlockHealth, LogEntry, LogQueryTerm } from "../../../api/types";
import { matteringAttributes } from "../../../explore/matteringAttributes";
import { AttributeName } from "../../../logs/AttributeName";
import { setApart } from "../../../logs/lineRepeats";
import { addTerm, termText } from "../../../logs/queryText";
import { useLineInsight } from "../../../logs/useLineInsight";
import { useMayView } from "../../../session/useMayView";
import { useThingSummary } from "../../../things/useThingSummary";
import { carryTime } from "../../../time/carryTime";
import { useViewMode } from "../../../ui/ViewToggle";
import { ConsoleIcon } from "../ConsoleIcon";
import { AttributeValue } from "./AttributeValue";
import { TemplateText } from "./ExploreEventTypes";
import { LineBand } from "./LineBand";
import { LineDiagnosisPart } from "./LineDiagnosisPart";
import { LineHistoryPart } from "./LineHistoryPart";
import { LineMessage } from "./LineMessage";
import { LineMore } from "./LineMore";
import { LinePartHead } from "./LinePartHead";
import { RequestTimeline } from "./RequestTimeline";

/** A service's state in words. */
const healthWords: Record<BlockHealth, string> = {
  Ok: "healthy",
  Warning: "needs a look",
  Critical: "failing",
  Unknown: "no state yet",
};

/** Props for {@link ExploreLine}. */
export interface ExploreLineProps {
  /** The line. */
  entry: LogEntry;
  /** The query's terms, whose attributes show first. */
  terms: readonly LogQueryTerm[];
  /** Opens the lines around it. */
  onAround(): void;
  /** The searched window, for the other records of its trace in Advanced. */
  window: { from: string; to: string };
  /**
   * Runs a query from Advanced, such as the records that passed a stack frame.
   *
   * @param query - The query.
   */
  onSearch(query: string): void;
  /**
   * Narrows the search to a trace's records, from Advanced.
   *
   * @param traceId - The trace.
   */
  onTrace(traceId: string): void;
  /**
   * Opens another record of its trace where it stands in the list, when the list holds it.
   *
   * @param entry - The record.
   * @returns Whether the list held it; when not, it opens under this line.
   */
  onOpen(entry: LogEntry): boolean;
}

/**
 * A log line opened where it stands (ADR 0058), as one card under a band in its level's tint (VEY-203) that explains
 * itself (ADR 0062). Its band says what happened when Veyra knows the error, with the level, the service, the full
 * time, and how often lines like it came; its chips say where it ran, beside the ways on: its request, the lines
 * around it, and in Advanced its JSON to copy. The message follows once, its parts told apart, then what the error
 * means and how to fix it, which Simple puts first. Simple adds the attributes that matter; Advanced adds the deadlock
 * it lost, the lines like it by hour and day, its request drawn, every attribute, its exception, and its trace, saying
 * each thing once. One record of its trace the list does not hold opens under it. Every link keeps the range.
 *
 * @param props - The line, the query's terms, the window, and the ways on from it.
 */
export function ExploreLine(props: ExploreLineProps) {
  const { entry, terms, onAround, window, onSearch, onTrace, onOpen } = props;
  const [params] = useSearchParams();
  const [mode] = useViewMode();
  const advanced = mode === "advanced";
  // A record of its trace that the list does not hold, opened from its trace's records.
  const [picked, setPicked] = useState<LogEntry | null>(null);
  const [copied, setCopied] = useState(false);
  const mayTraces = useMayView("traces");
  const service = useThingSummary("service", entry.serviceName, entry.environment);
  const host = entry.hostName ?? entry.resourceAttributes["host.name"] ?? null;
  const shown = entry.attributesHidden ? [] : matteringAttributes(entry, terms);
  const repeats = setApart(entry).messageKeys;
  const { insight } = useLineInsight(entry);
  const diagnosis = insight?.diagnosis ? (
    <LineDiagnosisPart diagnosis={insight.diagnosis} id={entry.id} advanced={advanced} />
  ) : null;

  /** Opens another record of its trace where the list holds it, or under this line. */
  function openOther(other: LogEntry) {
    setPicked(other.id === entry.id || onOpen(other) ? null : other);
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(JSON.stringify(entry, null, 2));
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div className={`ex-line ${entry.severity.toLowerCase()}`} role="group" aria-label="Line">
      <LineBand entry={entry} insight={insight} />
      <div className="ex-line-head">
        <div className="ex-line-where">
          <Link className="ex-chip" to={carryTime(`/services/${encodeURIComponent(entry.serviceName)}`, params)}>
            <ConsoleIcon name="services" size={14} />
            <span className={`ex-dot ${service?.health.toLowerCase() ?? "unknown"}`} aria-hidden="true" />
            {entry.serviceName}
            {service && (
              <span className={`ex-health ${service.health.toLowerCase()}`}> · {healthWords[service.health]}</span>
            )}
          </Link>
          {host && (
            <span className="ex-chip">
              <ConsoleIcon name="hosts" size={14} />
              {host}
            </span>
          )}
          {entry.environment && (
            <span className="ex-chip">
              <ConsoleIcon name="layers" size={14} />
              {entry.environment}
            </span>
          )}
        </div>
        <div className="ex-line-ways">
          {entry.traceId && mayTraces && (
            <Link className="cn-button primary" to={carryTime(`/traces/${entry.traceId}`, params)}>
              Its request →
            </Link>
          )}
          <button type="button" className="cn-button" onClick={onAround}>
            Lines around it
          </button>
          {advanced && (
            <button
              type="button"
              className="cn-button ex-line-copy advanced-only"
              aria-label={copied ? "Copied" : "Copy JSON"}
              title={copied ? "Copied" : "Copy JSON"}
              onClick={() => void copy()}
            >
              <ConsoleIcon name={copied ? "check" : "copy"} size={14} />
            </button>
          )}
        </div>
      </div>
      {/* Simple says what happened and how to fix it first, as its mockup does; Advanced reads the message first. */}
      {!advanced && diagnosis}
      <section className="ex-line-said" aria-labelledby={`ex-line-said-${entry.id}`}>
        <LinePartHead id={`ex-line-said-${entry.id}`} icon="logs" title="Message" />
        <LineMessage body={entry.body} fold={!advanced} />
      </section>
      {advanced && diagnosis}
      {/* The template the line was written from, with its values marked, and the way to every line of its type. */}
      {advanced && entry.eventType && (
        <p className="ex-line-template advanced-only">
          <span className="cn-meta">Template</span>{" "}
          {entry.template ? (
            <TemplateText template={entry.template} values={entry.attributes} />
          ) : (
            <span className="cn-meta">hidden for your teams</span>
          )}{" "}
          <button
            type="button"
            className="link-button"
            onClick={() => onSearch(addTerm(params.get("q") ?? "", termText("type", entry.eventType ?? "")))}
          >
            Lines of this type →
          </button>
        </p>
      )}
      {advanced && repeats.length > 0 && (
        <p className="ex-line-also advanced-only">
          Also carried as{" "}
          {repeats.map((key, index) => (
            <span key={key}>
              {index > 0 && ", "}
              <code className="attr-key">{key}</code>
            </span>
          ))}
        </p>
      )}
      {/* Advanced lists every attribute below, so the few that matter are Simple's alone. */}
      {!advanced && shown.length > 0 && (
        <dl className="ex-line-attributes">
          {shown.map((one) => (
            <div key={one.key}>
              <dt>
                <AttributeName name={one.key} also={one.also} />
              </dt>
              <dd className="mono">
                <AttributeValue name={one.key} value={one.value} />
              </dd>
            </div>
          ))}
        </dl>
      )}
      {advanced && insight?.history && (
        <LineHistoryPart history={insight.history} service={entry.serviceName} id={entry.id} />
      )}
      {advanced && entry.traceId && mayTraces && (
        <RequestTimeline entry={{ ...entry, traceId: entry.traceId }} window={window} onOpen={openOther} />
      )}
      {advanced && (
        <LineMore
          entry={entry}
          terms={terms}
          window={window}
          onSearch={onSearch}
          onTrace={onTrace}
          onOpen={openOther}
        />
      )}
      {advanced && picked && (
        <section className="ex-line-picked advanced-only" aria-label="From the trace">
          <h4 className="cn-section">From the trace</h4>
          <ExploreLine {...props} entry={picked} />
        </section>
      )}
    </div>
  );
}
