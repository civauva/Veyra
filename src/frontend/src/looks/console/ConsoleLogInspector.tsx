import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";

import type { LogEntry } from "../../api/types";
import { groupAttributes } from "../../logs/attributeGroups";
import { AttributeName } from "../../logs/AttributeName";
import { formatTime } from "../../logs/format";
import { levelName } from "../../logs/levelWords";
import { useRelatedLogs } from "../../logs/useRelatedLogs";
import { HelpTip } from "../../ui/HelpTip";
import { AttributesHiddenNote, SensitiveText } from "../../ui/HiddenValue";
import { useViewMode } from "../../ui/ViewToggle";
import { ConsoleStackTrace } from "./ConsoleStackTrace";

/** The attributes the Details tab shows in blocks of their own instead of as rows. */
const exceptionType = "exception.type";
const exceptionMessage = "exception.message";
const exceptionStack = "exception.stacktrace";
const ownBlocks: ReadonlySet<string> = new Set([exceptionType, exceptionMessage, exceptionStack]);

/** Messages longer than this, or of more than one line, are clamped in the head and shown whole under Details. */
const longMessage = 160;

/** Props for {@link ConsoleLogInspector}. */
export interface ConsoleLogInspectorProps {
  /** The record shown. */
  entry: LogEntry;
  /** Where it sits among the loaded records, from 0; null for a record of the trace the list does not hold. */
  index: number | null;
  /** How many records match, as the server counted them; null before the count arrives. */
  total: number | null;
  /** The searched window, for the records of the same trace. */
  window: { from: string; to: string };
  /** Shows the record before it, or null at the first. */
  onPrevious: (() => void) | null;
  /** Shows the record after it, or null at the last loaded one. */
  onNext: (() => void) | null;
  /** Narrows the search to the record's trace. */
  onTrace(traceId: string): void;
  /** Shows what happened a minute either side of the record. */
  onAround(entry: LogEntry): void;
  /** Opens another record of the trace, picked under Related. */
  onOpen(entry: LogEntry): void;
  /** Whether the event is shown large, across the whole screen instead of beside the events. */
  large: boolean;
  /** Shows the event large, or beside the events again. */
  onLarge(large: boolean): void;
  /** Runs a query on the Logs screen, such as the records that passed a stack frame (ADR 0034). */
  onSearch(query: string): void;
}

/** The inspector's tabs, as reference screenshot 6 names them. */
type Tab = "details" | "related" | "trace" | "json";

/**
 * Console's event inspector (VEY-74, reference screenshot 6): the record's level, time, and message, then tabs for its
 * details (exception, stack trace, attributes, and correlation), the other records of its trace, the trace itself,
 * and the record as JSON. Previous and Next step through the loaded records.
 *
 * VEY-115 gave it room: beside the events it is as tall as the screen and stays in view, its tabs scroll inside it,
 * a long message is clamped in the head and shown whole under Details, and a record under Related opens when clicked.
 *
 * VEY-117 made it readable: it opens large across the screen, the stack trace reads as frames with the framework's
 * folded away, and the attributes are grouped, with a repeated one shown once.
 */
export function ConsoleLogInspector({
  entry,
  index,
  total,
  window,
  onPrevious,
  onNext,
  onTrace,
  onAround,
  onOpen,
  large,
  onLarge,
  onSearch,
}: ConsoleLogInspectorProps) {
  const [tab, setTab] = useState<Tab>("details");
  const sectionRef = useRef<HTMLElement>(null);

  // The large view starts at the top of the screen; Escape leaves it, as it closes a menu or a dialog.
  useEffect(() => {
    if (!large) {
      return undefined;
    }

    sectionRef.current?.scrollIntoView({ block: "start" });

    function keyed(event: KeyboardEvent) {
      if (event.key === "Escape") {
        onLarge(false);
      }
    }

    document.addEventListener("keydown", keyed);

    return () => document.removeEventListener("keydown", keyed);
  }, [large, onLarge]);

  const related = useRelatedLogs(entry.traceId, window.from, window.to);
  const host = entry.hostName ?? entry.resourceAttributes["host.name"] ?? null;
  const relatedCount = related.items === null ? null : related.items.length;
  const tabs: [Tab, string][] = [
    ["details", "Details"],
    ["related", relatedCount === null ? "Related" : `Related (${relatedCount}${related.more ? "+" : ""})`],
    ["trace", "Trace"],
    ["json", "JSON"],
  ];

  return (
    <section
      ref={sectionRef}
      className={large ? "cn-card cn-inspector large" : "cn-card cn-inspector"}
      aria-labelledby="cn-inspector-title"
    >
      <header>
        <h2 id="cn-inspector-title">Event</h2>
        <HelpTip label="Event">
          One record with everything it carries. Details shows its whole message, its exception, its stack trace with
          the framework&apos;s frames folded away, its attributes grouped by what they describe, and what ties it to a
          trace; Related lists the other records of its trace in the searched window, and clicking one opens it here;
          JSON is the record as the API returns it. ⤢ shows the event across the screen; Esc puts it back. A frame of
          the service&apos;s own opens the code around its line, when an Admin linked the service to its repository
          under Settings, Code sources, and how often the service failed there in the range.
        </HelpTip>
        <span className="cn-step">
          <button type="button" aria-label="Previous event" disabled={!onPrevious} onClick={onPrevious ?? undefined}>
            ◀
          </button>
          {index === null ? "From the trace" : `${index + 1} of ${total === null ? "…" : total.toLocaleString("en")}`}
          <button type="button" aria-label="Next event" disabled={!onNext} onClick={onNext ?? undefined}>
            ▶
          </button>
        </span>
        <button
          type="button"
          className="cn-inspector-size"
          aria-label="Show the event large"
          aria-pressed={large}
          title={large ? "Back beside the events (Esc)" : "Show the event across the screen"}
          onClick={() => onLarge(!large)}
        >
          <span aria-hidden="true">{large ? "⤡" : "⤢"}</span>
        </button>
      </header>
      <div className="cn-inspector-body">
        <p className="cn-inspector-when">
          <span className={`cn-level ${entry.severity.toLowerCase()}`}>{levelName[entry.severity]}</span>
          <span className="mono">{formatTime(entry.timestamp)}</span>
        </p>
        <h3 className="cn-inspector-message" title={isLong(entry.body) ? entry.body : undefined}>
          <SensitiveText value={entry.body} />
        </h3>
        <p className="cn-inspector-where">
          {/* The service and the host open their own screens (VEY-83). */}
          {entry.serviceName && (
            <Link className="cn-cell-link" to={`/metrics/services/${encodeURIComponent(entry.serviceName)}`}>
              {entry.serviceName}
            </Link>
          )}
          {host && (
            <>
              {entry.serviceName && " · "}
              <Link className="cn-cell-link" to={`/metrics/hosts/${encodeURIComponent(host)}`}>
                {host}
              </Link>
            </>
          )}
          {entry.environment && (
            <>
              {(entry.serviceName || host) && " · "}
              {entry.environment}
            </>
          )}
        </p>
      </div>
      <div className="cn-tabs" role="tablist" aria-label="Event">
        {tabs.map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            id={`cn-inspector-tab-${id}`}
            aria-selected={tab === id}
            aria-controls="cn-inspector-panel"
            onClick={() => setTab(id)}
          >
            {label}
          </button>
        ))}
      </div>
      <div
        className={
          tab === "json" ? "cn-inspector-body cn-inspector-panel fill" : "cn-inspector-body cn-inspector-panel"
        }
        role="tabpanel"
        id="cn-inspector-panel"
        aria-labelledby={`cn-inspector-tab-${tab}`}
      >
        {tab === "details" && (
          <Details entry={entry} host={host} window={window} onAround={onAround} onSearch={onSearch} />
        )}
        {tab === "related" && (
          <Related
            items={related.items}
            more={related.more}
            entry={entry}
            onTrace={onTrace}
            onOpen={(item) => {
              setTab("details");
              onOpen(item);
            }}
          />
        )}
        {tab === "trace" && <Trace entry={entry} onTrace={onTrace} />}
        {tab === "json" && <pre className="cn-code">{JSON.stringify(entry, null, 2)}</pre>}
      </div>
    </section>
  );
}

/** Whether a message is clamped in the head, so Details shows it whole. */
function isLong(body: string): boolean {
  return body.length > longMessage || body.includes("\n");
}

/** The record's exception, stack trace, attributes, and correlation, with the actions that pivot from it. */
function Details({
  entry,
  host,
  window,
  onAround,
  onSearch,
}: {
  entry: LogEntry;
  host: string | null;
  window: { from: string; to: string };
  onAround(entry: LogEntry): void;
  onSearch(query: string): void;
}) {
  const [copied, setCopied] = useState(false);
  const [mode] = useViewMode();
  const type = entry.attributes[exceptionType];
  const message = entry.attributes[exceptionMessage];
  const stack = entry.attributes[exceptionStack];
  const groups = groupAttributes(entry, mode === "advanced", ownBlocks);

  async function copy() {
    try {
      await navigator.clipboard.writeText(JSON.stringify(entry, null, 2));
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  return (
    // In the large view the message, exception, and stack trace stand on the left and the rest on the right.
    <div className="cn-details">
      {(isLong(entry.body) || type || message || stack) && (
        <div className="cn-details-main">
          {isLong(entry.body) && (
            <>
              <h4 className="cn-section">Message</h4>
              <pre className="cn-code">{entry.body}</pre>
            </>
          )}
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
              <h4 className="cn-section" id="cn-stack-title">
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
                labelledBy="cn-stack-title"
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
              <section key={group.name} className="cn-attr-group" aria-labelledby={`cn-attr-${group.name}`}>
                <h5 id={`cn-attr-${group.name}`}>{group.name}</h5>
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
              {entry.traceId ? <Link to={`/traces/${entry.traceId}`}>{entry.traceId.slice(0, 12)}…</Link> : "—"}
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
          {entry.traceId && (
            <Link className="cn-button primary" to={`/traces/${entry.traceId}`}>
              View trace →
            </Link>
          )}
          <button type="button" className="cn-button" onClick={() => onAround(entry)}>
            Logs around this
          </button>
          <button type="button" className="cn-button" onClick={() => void copy()}>
            {copied ? "Copied" : "Copy JSON"}
          </button>
        </div>
      </div>
    </div>
  );
}

/** The other records of the trace, oldest first; each opens in the inspector. */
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

/** The trace the record belongs to, and the ways into it. */
function Trace({ entry, onTrace }: { entry: LogEntry; onTrace(traceId: string): void }) {
  if (!entry.traceId) {
    return <p className="cn-empty-line">The record belongs to no trace.</p>;
  }

  return (
    <>
      <dl className="cn-kv">
        <div>
          <dt>Trace ID</dt>
          <dd className="mono">{entry.traceId}</dd>
        </div>
        <div>
          <dt>Span ID</dt>
          <dd className="mono">{entry.spanId ?? "—"}</dd>
        </div>
      </dl>
      <div className="cn-inspector-actions">
        <Link className="cn-button primary" to={`/traces/${entry.traceId}`}>
          Open the trace →
        </Link>
        <button type="button" className="cn-button" onClick={() => onTrace(entry.traceId ?? "")}>
          Filter by this trace
        </button>
      </div>
    </>
  );
}
