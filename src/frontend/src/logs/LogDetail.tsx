import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router";

import type { LogEntry } from "../api/types";
import { HelpTip } from "../ui/HelpTip";
import { AttributesHiddenNote, SensitiveText } from "../ui/HiddenValue";
import { AttributeName } from "./AttributeName";
import { formatInstant, formatUtc } from "./format";
import { SeverityBadge } from "./SeverityBadge";
import { useViewMode } from "../ui/ViewToggle";

/** The OpenTelemetry attribute that holds an exception's stack trace; it is shown as a block, not as a row. */
const stackTraceAttribute = "exception.stacktrace";

/** When the panel is an overlay rather than a column; matches the breakpoint in logs.css. */
const overlayQuery = "(max-width: 1199px)";

/** Props for {@link LogDetail}. */
interface LogDetailProps {
  /** The record to show. */
  entry: LogEntry;
  /** Filters the list to the record's trace. */
  onSameTrace: (traceId: string) => void;
  /** Shows one minute either side of the record in its service. */
  onAround: (entry: LogEntry) => void;
  /** Closes the panel. */
  onClose: () => void;
}

/**
 * Everything about one record: message, stack trace, attributes, resource, and trace, with actions that pivot the
 * search from it. A column on wide screens, a drawer on tablets, and full screen on phones.
 */
export function LogDetail({ entry, onSameTrace, onAround, onClose }: LogDetailProps) {
  const [mode] = useViewMode();
  const [copyState, setCopyState] = useState<"idle" | "copied" | "failed">("idle");
  const closeRef = useRef<HTMLButtonElement>(null);

  // On tablets and phones the panel covers the list, so the keyboard moves into it when it opens. On wide screens
  // focus stays in the list, where the arrow keys move the selection.
  useEffect(() => {
    if (window.matchMedia?.(overlayQuery).matches) {
      closeRef.current?.focus();
    }
  }, []);
  const stackTrace = entry.attributes[stackTraceAttribute];
  const attributes = Object.entries(entry.attributes).filter(([key]) => key !== stackTraceAttribute);
  const resource = entry.resourceAttributes;
  const context = [
    entry.serviceName,
    entry.environment,
    resource["host.name"] && `host ${resource["host.name"]}`,
    resource["service.version"] && `v${resource["service.version"]}`,
  ]
    .filter(Boolean)
    .join(" · ");

  async function copy() {
    try {
      // The clipboard exists only in secure contexts, so plain-HTTP installations land in the catch.
      await navigator.clipboard.writeText(JSON.stringify(entry, null, 2));
      setCopyState("copied");
    } catch {
      setCopyState("failed");
    }
  }

  return (
    <section className="detail" aria-label="Selected record">
      <div className="detail-top">
        <SeverityBadge severity={entry.severity} />
        <span className="mono detail-time" title={formatUtc(entry.timestamp)}>
          {formatInstant(entry.timestamp)}
        </span>
        <button
          ref={closeRef}
          type="button"
          className="button detail-close"
          aria-label="Close the record"
          onClick={onClose}
        >
          ×
        </button>
      </div>

      <h2 className="detail-message">
        <SensitiveText value={entry.body} />
      </h2>
      <p className="detail-context">{context}</p>

      {stackTrace && <pre className="detail-stack mono">{stackTrace}</pre>}

      <Fields
        title="Attributes"
        fields={attributes}
        empty={entry.attributesHidden ? "No attribute your teams show." : "This record has no attributes."}
        hidden={entry.attributesHidden}
        help={
          <>
            What the application attached to this one record, such as the route or an order number. The Advanced view
            can filter by one, to find records like it.
          </>
        }
      />
      {mode === "advanced" && (
        <Fields
          title="Resource"
          fields={Object.entries(resource)}
          empty="The sender described no resource."
          help={
            <>
              What sent the record, the same for every record of that process: service.name, its version, host.name, and
              the like. The OpenTelemetry SDK or the Collector sets them.
            </>
          }
        />
      )}
      {mode === "advanced" && entry.traceId && (
        <Fields
          title="Trace"
          fields={[
            ["Trace ID", entry.traceId],
            ...(entry.spanId ? ([["Span ID", entry.spanId]] as [string, string][]) : []),
          ]}
          help={
            <>
              The request this record was written in, and the span of it that was running. Open trace shows that
              request; Same trace lists every record written in it.
            </>
          }
        />
      )}

      <div className="detail-actions">
        {entry.traceId && (
          <Link className="button" to={`/traces/${entry.traceId}?at=${encodeURIComponent(entry.timestamp)}`}>
            Open trace
          </Link>
        )}
        {entry.traceId && (
          <button type="button" className="button" onClick={() => onSameTrace(entry.traceId ?? "")}>
            Same trace
          </button>
        )}
        <button type="button" className="button" onClick={() => onAround(entry)}>
          ± 1 minute, this service
        </button>
        <button type="button" className="button" onClick={() => void copy()}>
          Copy JSON
        </button>
        <span role="status" className="detail-copied">
          {copyState === "copied" ? "Copied" : copyState === "failed" ? "Copying needs HTTPS" : ""}
        </span>
      </div>
    </section>
  );
}

/** Props for {@link Fields}. */
interface FieldsProps {
  /** The section heading. */
  title: string;
  /** Name and value pairs. */
  fields: [string, string][];
  /** What to say when there are none; omitted sections with no fields are hidden. */
  empty?: string;
  /** What the section holds, behind the question mark beside its heading. */
  help: ReactNode;
  /** Whether the person's teams hide request details, so only some fields came (ADR 0047). */
  hidden?: boolean;
}

/** One titled list of name and value pairs, with a question mark that explains it. */
function Fields({ title, fields, empty, help, hidden = false }: FieldsProps) {
  if (fields.length === 0 && !empty) {
    return null;
  }

  return (
    <section className="detail-fields">
      <div className="detail-fields-head">
        <h3 className="section-title">{title}</h3>
        <HelpTip label={title}>{help}</HelpTip>
      </div>
      {fields.length === 0 ? (
        <p className="filter-note">{empty}</p>
      ) : (
        <dl>
          {fields.map(([name, value]) => (
            <div key={name}>
              <dt>
                <AttributeName name={name} />
              </dt>
              <dd className="mono">{value}</dd>
            </div>
          ))}
        </dl>
      )}
      {hidden && <AttributesHiddenNote />}
    </section>
  );
}
