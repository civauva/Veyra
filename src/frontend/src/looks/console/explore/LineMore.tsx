import { useState } from "react";
import { Link, useSearchParams } from "react-router";

import type { LogEntry } from "../../../api/types";
import { groupAttributes } from "../../../logs/attributeGroups";
import { AttributeName } from "../../../logs/AttributeName";
import { formatTime } from "../../../logs/format";
import { levelName } from "../../../logs/levelWords";
import { useRelatedLogs } from "../../../logs/useRelatedLogs";
import { AttributesHiddenNote, SensitiveText } from "../../../ui/HiddenValue";
import { carryTime } from "../../../time/carryTime";
import { ConsoleStackTrace } from "../ConsoleStackTrace";

/** The attributes shown in blocks of their own instead of as rows. */
const exceptionType = "exception.type";
const exceptionMessage = "exception.message";
const exceptionStack = "exception.stacktrace";
const ownBlocks: ReadonlySet<string> = new Set([exceptionType, exceptionMessage, exceptionStack]);

/** Props for {@link LineMore}. */
export interface LineMoreProps {
  /** The line. */
  entry: LogEntry;
  /** The searched window, for the other records of the line's trace. */
  window: { from: string; to: string };
  /**
   * Runs a query, such as the records that passed a stack frame (ADR 0034).
   *
   * @param query - The query.
   */
  onSearch(query: string): void;
  /**
   * Narrows the search to a trace's records.
   *
   * @param traceId - The trace.
   */
  onTrace(traceId: string): void;
  /**
   * Opens another record of the trace, picked from its records.
   *
   * @param entry - The record.
   */
  onOpen(entry: LogEntry): void;
}

/**
 * The Advanced part of a log line opened where it stands (ADR 0058), which took the place of the inspector beside the
 * list: its exception and stack trace, with the framework's frames folded away and a frame of the service's own
 * opening its code; every attribute, grouped by what it describes; what ties it to a trace; the record as JSON to
 * copy; and the other records of its trace in the searched window, each opening when clicked.
 *
 * @param props - The line, the window, and how to search, narrow to the trace, and open a record.
 */
export function LineMore({ entry, window, onSearch, onTrace, onOpen }: LineMoreProps) {
  const related = useRelatedLogs(entry.traceId, window.from, window.to);
  const host = entry.hostName ?? entry.resourceAttributes["host.name"] ?? null;
  const titleId = `ex-line-related-${entry.id}`;

  return (
    <div className="ex-line-more advanced-only">
      <Details entry={entry} host={host} window={window} onSearch={onSearch} />
      <section className="ex-line-related" aria-labelledby={titleId}>
        <h4 className="cn-section" id={titleId}>
          Its trace&apos;s records
          {related.items !== null && ` (${related.items.length}${related.more ? "+" : ""})`}
        </h4>
        <Related items={related.items} more={related.more} entry={entry} onTrace={onTrace} onOpen={onOpen} />
      </section>
    </div>
  );
}

/** The record's exception, stack trace, attributes, and correlation, with the actions that pivot from it. */
function Details({
  entry,
  host,
  window,
  onSearch,
}: {
  entry: LogEntry;
  host: string | null;
  window: { from: string; to: string };
  onSearch(query: string): void;
}) {
  const [params] = useSearchParams();
  const [copied, setCopied] = useState(false);
  const type = entry.attributes[exceptionType];
  const message = entry.attributes[exceptionMessage];
  const stack = entry.attributes[exceptionStack];
  const groups = groupAttributes(entry, true, ownBlocks);

  async function copy() {
    try {
      await navigator.clipboard.writeText(JSON.stringify(entry, null, 2));
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  return (
    // On a wide screen the exception and stack trace stand on the left and the rest on the right.
    <div className="cn-details">
      {(type || message || stack) && (
        <div className="cn-details-main">
          {(type || message) && (
            <>
              <h4 className="cn-section">Exception</h4>
              <pre className="cn-code">
                {type && <span className="cn-code-bad">{type}</span>}
                {type && message ? ": " : ""}
                {message}
              </pre>
            </>
          )}
          {stack && (
            <>
              <h4 className="cn-section" id={`cn-stack-title-${entry.id}`}>
                Stack trace
              </h4>
              {/* The exception's own line is shown above, so the trace starts at its frames. */}
              <ConsoleStackTrace
                key={entry.id}
                text={stack}
                skip={type && message ? `${type}: ${message}` : null}
                code={{
                  service: entry.serviceName,
                  // The commit the build ran, when the service sends it (OpenTelemetry's vcs conventions).
                  revision: entry.resourceAttributes["vcs.ref.head.revision"] ?? null,
                  window,
                  onSearch,
                }}
                labelledBy={`cn-stack-title-${entry.id}`}
              />
            </>
          )}
        </div>
      )}
      <div className="cn-details-side">
        <h4 className="cn-section">Attributes</h4>
        {groups.length === 0
          ? !entry.attributesHidden && <p className="cn-empty-line">The record has no attributes of its own.</p>
          : groups.map((group) => (
              <section key={group.name} className="cn-attr-group" aria-labelledby={`cn-attr-${entry.id}-${group.name}`}>
                <h5 id={`cn-attr-${entry.id}-${group.name}`}>{group.name}</h5>
                <dl className="cn-kv">
                  {group.rows.map((row) => (
                    <div key={row.keys[0]}>
                      <dt>
                        <AttributeName name={row.keys[0] ?? ""} also={row.keys.slice(1)} />
                      </dt>
                      <dd>{row.value}</dd>
                    </div>
                  ))}
                </dl>
              </section>
            ))}
        {/* The server kept only what says what sent the record and where it ran (ADR 0047). */}
        {entry.attributesHidden && <AttributesHiddenNote />}
        <h4 className="cn-section">Correlation</h4>
        <dl className="cn-correlation">
          <div>
            <dt>Trace</dt>
            <dd className="mono">
              {entry.traceId ? (
                <Link to={carryTime(`/traces/${entry.traceId}`, params)}>{entry.traceId.slice(0, 12)}…</Link>
              ) : (
                "—"
              )}
            </dd>
          </div>
          <div>
            <dt>Span</dt>
            <dd className="mono">{entry.spanId ? `${entry.spanId.slice(0, 8)}…` : "—"}</dd>
          </div>
          <div>
            <dt>Host</dt>
            <dd>{host ?? "—"}</dd>
          </div>
          <div>
            <dt>Environment</dt>
            <dd>{entry.environment ?? "—"}</dd>
          </div>
        </dl>
        <div className="cn-inspector-actions">
          <button type="button" className="cn-button" onClick={() => void copy()}>
            {copied ? "Copied" : "Copy JSON"}
          </button>
        </div>
      </div>
    </div>
  );
}

/** The other records of the trace, oldest first; each opens when clicked. */
function Related({
  items,
  more,
  entry,
  onTrace,
  onOpen,
}: {
  items: LogEntry[] | null;
  more: boolean;
  entry: LogEntry;
  onTrace(traceId: string): void;
  onOpen(entry: LogEntry): void;
}) {
  if (!entry.traceId) {
    return <p className="cn-empty-line">The record belongs to no trace, so nothing ties other records to it.</p>;
  }

  if (items === null) {
    return <p className="cn-empty-line">Reading the trace's records…</p>;
  }

  return (
    <>
      <ol className="cn-related">
        {items.map((item) => (
          <li key={item.id}>
            <button
              type="button"
              className="cn-related-row"
              aria-current={item.id === entry.id ? "true" : undefined}
              title={item.body}
              onClick={() => onOpen(item)}
            >
              <span className="mono">{formatTime(item.timestamp)}</span>
              <span className={`cn-level ${item.severity.toLowerCase()}`}>{levelName[item.severity]}</span>
              <span className="cn-related-text">
                <b>{item.serviceName}</b> <SensitiveText value={item.body} />
              </span>
            </button>
          </li>
        ))}
      </ol>
      <button type="button" className="cn-button" onClick={() => onTrace(entry.traceId ?? "")}>
        {more ? "Show all of the trace's records" : "Show only the trace's records"}
      </button>
    </>
  );
}
