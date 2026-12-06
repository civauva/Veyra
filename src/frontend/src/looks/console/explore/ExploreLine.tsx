import { useState } from "react";
import { Link, useSearchParams } from "react-router";

import type { BlockHealth, LogEntry, LogQueryTerm } from "../../../api/types";
import { matteringAttributes } from "../../../explore/matteringAttributes";
import { AttributeName } from "../../../logs/AttributeName";
import { useMayView } from "../../../session/useMayView";
import { useThingSummary } from "../../../things/useThingSummary";
import { carryTime } from "../../../time/carryTime";
import { SensitiveText } from "../../../ui/HiddenValue";
import { useViewMode } from "../../../ui/ViewToggle";
import { LineMore } from "./LineMore";

/** A service's state in words. */
const healthWords: Record<BlockHealth, string> = {
  Ok: "healthy",
  Caution: "needs a look",
  Warning: "failing",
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
 * A log line opened where it stands (ADR 0058): what it says, the attributes that matter, and the ways on: its
 * request, its service with the service's state, and the lines around it. Every time keeps the range. Advanced adds
 * below it everything the record carries and the other records of its trace; one the list does not hold opens under it.
 *
 * @param props - The line, the query's terms, the window, and the ways on from it.
 */
export function ExploreLine(props: ExploreLineProps) {
  const { entry, terms, onAround, window, onSearch, onTrace, onOpen } = props;
  const [params] = useSearchParams();
  const [mode] = useViewMode();
  // A record of its trace that the list does not hold, opened from its trace's records.
  const [picked, setPicked] = useState<LogEntry | null>(null);
  const mayTraces = useMayView("traces");
  const service = useThingSummary("service", entry.serviceName, entry.environment);
  const shown = entry.attributesHidden ? [] : matteringAttributes(entry, terms);

  return (
    <div className="ex-line" role="group" aria-label="Line">
      <p className="ex-line-message">
        <SensitiveText value={entry.body} />
      </p>
      {shown.length > 0 && (
        <dl className="ex-line-attributes">
          {shown.map((one) => (
            <div key={one.key}>
              <dt>
                <AttributeName name={one.key} also={one.also} />
              </dt>
              <dd className="mono">{one.value}</dd>
            </div>
          ))}
        </dl>
      )}
      <div className="ex-line-ways">
        {entry.traceId && mayTraces && (
          <Link className="cn-button" to={carryTime(`/traces/${entry.traceId}`, params)}>
            Its request →
          </Link>
        )}
        <Link className="cn-button" to={carryTime(`/services/${encodeURIComponent(entry.serviceName)}`, params)}>
          {entry.serviceName}
          {service && (
            <span className={`ex-health ${service.health.toLowerCase()}`}> · {healthWords[service.health]}</span>
          )}
        </Link>
        <button type="button" className="cn-button" onClick={onAround}>
          Lines around it
        </button>
      </div>
      {mode === "advanced" && (
        <LineMore
          entry={entry}
          window={window}
          onSearch={onSearch}
          onTrace={onTrace}
          onOpen={(other) => setPicked(other.id === entry.id || onOpen(other) ? null : other)}
        />
      )}
      {mode === "advanced" && picked && (
        <section className="ex-line-picked advanced-only" aria-label="From the trace">
          <h4 className="cn-section">From the trace</h4>
          <ExploreLine {...props} entry={picked} />
        </section>
      )}
    </div>
  );
}
