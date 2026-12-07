import { Link, useSearchParams } from "react-router";

import type { LogEntry, LogQueryTerm } from "../../../api/types";
import { groupAttributes } from "../../../logs/attributeGroups";
import { AttributeName } from "../../../logs/AttributeName";
import { formatOffset } from "../../../logs/format";
import { setApart, type SetApart } from "../../../logs/lineRepeats";
import { useRelatedLogs } from "../../../logs/useRelatedLogs";
import { AttributesHiddenNote, SensitiveText } from "../../../ui/HiddenValue";
import { carryTime } from "../../../time/carryTime";
import { ConsoleStackTrace } from "../ConsoleStackTrace";
import { AttributeValue } from "./AttributeValue";

/** The attributes shown in blocks of their own instead of as rows. */
const exceptionType = "exception.type";
const exceptionMessage = "exception.message";
const exceptionStack = "exception.stacktrace";
const ownBlocks: ReadonlySet<string> = new Set([exceptionType, exceptionMessage, exceptionStack]);

/** Props for {@link LineMore}. */
export interface LineMoreProps {
  /** The line. */
  entry: LogEntry;
  /** The query's terms, whose attributes are marked as asked about. */
  terms: readonly LogQueryTerm[];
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
 * list. On the left, its exception and stack trace, with the framework's frames folded away and a frame of the
 * service's own opening its code, and every attribute, grouped by what it describes, the ones the query asked about
 * marked, each value drawn as what it is (ADR 0062). On the right, its Trace card: the trace, span, and parent span,
 * with the keys that repeat them, its request as a small picture of its failed spans and records, and the trace's
 * other records in the searched window as a timeline, each opening when clicked (VEY-203). What the line says
 * elsewhere is not listed again.
 *
 * @param props - The line, the query's terms, the window, and how to search, narrow to the trace, and open a record.
 */
export function LineMore({ entry, terms, window, onSearch, onTrace, onOpen }: LineMoreProps) {
  const apart = setApart(entry);

  return (
    <div className="ex-line-more advanced-only">
      <div className="ex-line-main">
        <Failure entry={entry} window={window} onSearch={onSearch} />
        <Attributes entry={entry} apart={apart} terms={terms} />
      </div>
      <Trace entry={entry} apart={apart} window={window} onTrace={onTrace} onOpen={onOpen} />
    </div>
  );
}

/** The record's exception and stack trace, when it carries them. */
function Failure({
  entry,
  window,
  onSearch,
}: {
  entry: LogEntry;
  window: { from: string; to: string };
  onSearch(query: string): void;
}) {
  const type = entry.attributes[exceptionType];
  const message = entry.attributes[exceptionMessage];
  const stack = entry.attributes[exceptionStack];

  if (!type && !message && !stack) {
    return null;
  }

  return (
    <>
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
    </>
  );
}

/** Every attribute that says something of its own, grouped, as rows of a table; the asked-about ones marked. */
function Attributes({ entry, apart, terms }: { entry: LogEntry; apart: SetApart; terms: readonly LogQueryTerm[] }) {
  const groups = groupAttributes({ ...entry, attributes: apart.attributes }, true, ownBlocks);
  const asked = new Set(terms.filter((term) => term.field === "attribute" && term.key).map((term) => term.key));

  return (
    <>
      <h4 className="cn-section">Attributes</h4>
      {groups.length === 0 && !entry.attributesHidden && (
        <p className="cn-empty-line">The record has no attributes of its own.</p>
      )}
      {groups.map((group) => (
        <section key={group.name} className="ex-attr-group" aria-labelledby={`ex-attr-${entry.id}-${group.name}`}>
          <h5 id={`ex-attr-${entry.id}-${group.name}`}>{group.name}</h5>
          <dl className="ex-attrs">
            {group.rows.map((row) => {
              const isAsked = row.keys.some((key) => asked.has(key));

              return (
                <div key={row.keys[0]} className={isAsked ? "asked" : undefined}>
                  <dt>
                    <AttributeName name={row.keys[0] ?? ""} also={row.keys.slice(1)} />
                    {isAsked && <span className="ex-asked">In the query</span>}
                  </dt>
                  <dd className="mono">
                    <AttributeValue name={row.keys[0] ?? ""} value={row.value} />
                  </dd>
                </div>
              );
            })}
          </dl>
        </section>
      ))}
      {/* The server kept only what says what sent the record and where it ran (ADR 0047). */}
      {entry.attributesHidden && <AttributesHiddenNote />}
    </>
  );
}

/** The keys a record's logger repeated an ID under, after the ID's own name. */
function Keys({ keys }: { keys: string[] }) {
  return (
    <>
      {keys.map((key) => (
        <code key={key} className="attr-key">
          {key}
        </code>
      ))}
    </>
  );
}

/** The Trace card: the record's trace, span, and parent span, and the trace's records as a timeline. */
function Trace({
  entry,
  apart,
  window,
  onTrace,
  onOpen,
}: {
  entry: LogEntry;
  apart: SetApart;
  window: { from: string; to: string };
  onTrace(traceId: string): void;
  onOpen(entry: LogEntry): void;
}) {
  const [params] = useSearchParams();
  const related = useRelatedLogs(entry.traceId, window.from, window.to);
  const titleId = `ex-line-trace-${entry.id}`;

  return (
    <section className="ex-line-trace" aria-labelledby={titleId}>
      <h4 className="cn-section" id={titleId}>
        Trace
      </h4>
      <dl className="ex-trace-ids">
        <div>
          <dt>
            Trace <Keys keys={apart.traceKeys} />
          </dt>
          <dd className="mono">
            {entry.traceId ? <Link to={carryTime(`/traces/${entry.traceId}`, params)}>{entry.traceId}</Link> : "—"}
          </dd>
        </div>
        <div>
          <dt>
            Span <Keys keys={apart.spanKeys} />
          </dt>
          <dd className="mono">{entry.spanId ?? "—"}</dd>
        </div>
        {apart.parent && (
          <div>
            <dt>
              Parent span <Keys keys={apart.parentKeys} />
            </dt>
            <dd className="mono">{apart.parent}</dd>
          </div>
        )}
      </dl>
      {entry.traceId ? (
        <>
          <h5>
            Its records
            {related.items !== null && ` (${related.items.length}${related.more ? "+" : ""})`}
          </h5>
          <Related items={related.items} more={related.more} entry={entry} onTrace={onTrace} onOpen={onOpen} />
        </>
      ) : (
        <p className="cn-empty-line">The record belongs to no trace, so nothing ties other records to it.</p>
      )}
    </section>
  );
}

/** The trace's records, oldest first, each at its offset from the first; this line marked; each opens when clicked. */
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
  if (items === null) {
    return <p className="cn-empty-line">Reading the trace&apos;s records…</p>;
  }

  // Offsets count from the earliest record, whatever order the records came in.
  const first = Math.min(...items.map((item) => Date.parse(item.timestamp)));

  return (
    <>
      <ol className="ex-timeline">
        {items.map((item) => {
          const isThis = item.id === entry.id;

          return (
            <li key={item.id} className={item.severity.toLowerCase()}>
              <button
                type="button"
                className="ex-timeline-row"
                aria-current={isThis ? "true" : undefined}
                title={item.body}
                onClick={() => onOpen(item)}
              >
                <span className="ex-timeline-at mono">{formatOffset(Date.parse(item.timestamp) - first)}</span>
                <span className="ex-timeline-text">
                  {isThis ? (
                    <b>This line</b>
                  ) : (
                    <>
                      {item.serviceName !== entry.serviceName && <b>{item.serviceName} </b>}
                      <SensitiveText value={item.body} />
                    </>
                  )}
                </span>
              </button>
            </li>
          );
        })}
      </ol>
      <button type="button" className="cn-button" onClick={() => onTrace(entry.traceId ?? "")}>
        {more ? "Show all of the trace's records" : "Show only the trace's records"}
      </button>
    </>
  );
}
