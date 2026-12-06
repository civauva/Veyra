import { useEffect, useRef, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router";

import type { LogEntry, Trace, TraceSpan } from "../../../api/types";
import { formatCount, formatInstant, formatTime } from "../../../logs/format";
import { levelName } from "../../../logs/levelWords";
import { termText } from "../../../logs/queryText";
import { criticalShare, firstException, shortTraceId, traceLevels } from "../../../traces/traceFigures";
import { formatDuration, startOf } from "../../../traces/traceMath";
import { dayAndClock } from "../../../traces/traceWords";
import { attributeHref, routeOfSpan, serviceOfSpan, useTraceView } from "../../../traces/traceView";
import { useFoldRuns } from "../../../traces/useFoldRuns";
import { useTrace, useTraceRecords } from "../../../traces/useTrace";
import { HelpTip } from "../../../ui/HelpTip";
import { ScreenBar } from "../../../ui/ScreenBar";
import { BlockArt } from "../../../ui/BlockArt";
import { pulseOnce } from "../../../ui/useHashPulse";
import { useViewMode } from "../../../ui/ViewToggle";
import { ConsoleIcon } from "../ConsoleIcon";
import { SqlFigure } from "../database/sqlParts";
import "./consoleTraces.css";
import { AttributesHiddenNote, SensitiveText } from "../../../ui/HiddenValue";
import { NPlusOneCards } from "./NPlusOneCards";
import { SpanAttributes } from "./SpanAttributes";
import { TraceWaterfall } from "./TraceWaterfall";
import { BusyBox } from "../../../ui/BusyBox";
import { DataTable, type TableColumn } from "../../../ui/instruments";
import { explorePath, exploreWith } from "../../../explore/exploreAddress";
import { carryTime } from "../../../time/carryTime";

/** The tabs of a trace. */
type TraceTab = "spans" | "logs" | "attributes";

/**
 * Console's trace (VEY-79, ADR 0029): its head with the facts and the ways onward, the figures of the trace, and tabs
 * for the spans, the trace's records, and its resource. The waterfall marks the critical path; the chosen span shows
 * its attributes, its exception, and its records. The trace is read again every 30 seconds, as spans may still arrive.
 */
export function ConsoleTrace() {
  const { traceId = "" } = useParams();
  const [params] = useSearchParams();
  const at = params.get("at");
  const [errorsOnly, setErrorsOnly] = useState(false);
  const trace = useTrace(traceId, at, errorsOnly);
  const trail = [{ label: "Traces", to: "/explore/traces" }, { label: traceId.slice(0, 8) || "Trace" }];

  if (trace.notFound) {
    return (
      <main className="cn-screen sq tr">
        <ScreenBar trail={trail} view />
        <p className="cn-empty">
          No span of trace <span className="mono">{traceId}</span> is stored. It may be older than the traces kept, or
          its services did not sample it.
        </p>
      </main>
    );
  }

  if (trace.data === null) {
    return (
      <main className="cn-screen sq tr" aria-busy="true">
        <ScreenBar trail={trail} view />
        {trace.error ? (
          <p className="cn-error" role="alert">
            {trace.error}
          </p>
        ) : (
          <BusyBox message="Reading the trace…" />
        )}
      </main>
    );
  }

  // The server answers 404 for a trace without spans; the first span stands in for a root that has not arrived.
  const root = trace.data.spans.find((span) => span.parentSpanId === null) ?? trace.data.spans[0];

  if (!root) {
    return null;
  }

  return (
    <TraceView
      key={trace.data.traceId}
      trace={trace.data}
      root={root}
      at={at}
      error={trace.error}
      errorsOnly={errorsOnly}
      onErrorsOnly={setErrorsOnly}
    />
  );
}

/** Props for {@link TraceView}. */
interface TraceViewProps {
  /** The trace. */
  trace: Trace;
  /** Its root span, or its first span when the root has not arrived. */
  root: TraceSpan;
  /** When the trace is known to have happened, from the address, or null. */
  at: string | null;
  /** Why the latest refresh failed, or null. */
  error: string | null;
  /** Whether the server was asked for the failed spans and the spans above them only. */
  errorsOnly: boolean;
  /** Asks for the failed spans only, or for every span again. */
  onErrorsOnly: (errorsOnly: boolean) => void;
}

/** The trace once it arrived: head, figures, tabs, and the tab's panels. */
function TraceView({ trace, root, at, error, errorsOnly, onErrorsOnly }: TraceViewProps) {
  const [mode] = useViewMode();
  const advanced = mode === "advanced";
  const { spans, summary } = trace;
  const [params] = useSearchParams();
  const [tab, setTab] = useState<TraceTab>("spans");
  // The span shown and the zoom are in the address (ADR 0058), so a reload or a shared link shows the same view. The
  // cause is the first thing worth reading, so the trace opens on it, or on its root when nothing failed.
  const view = useTraceView();
  const selected = view.span || (summary.cause ?? root.spanId);
  const setSelected = view.setSpan;
  const bounds = { start: Date.parse(summary.start), end: Date.parse(summary.start) + summary.durationMs };
  const records = useTraceRecords(trace, selected);
  const failed = summary.failed > 0;
  const exception = firstException(trace);
  const critical = criticalShare(trace);
  const [copied, setCopied] = useState(false);
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
  const runs = useFoldRuns(trace.traceId, at);
  // The span a link asked to see, brought into view and pulsed once it is drawn; the count tells two asks apart.
  const [jump, setJump] = useState<{ spanId: string; count: number } | null>(null);
  const screen = useRef<HTMLElement>(null);
  // The ask last brought into view, so a later pick of another span does not bring the old one back.
  const shown = useRef(0);
  const selectedSpan = spans.find((span) => span.spanId === selected) ?? runs.find(selected);

  useEffect(() => {
    // The pick goes through the address and may be drawn after the ask; the row is pulsed once it shows as picked.
    if (!jump || jump.count === shown.current || selected !== jump.spanId) {
      return;
    }

    const row = screen.current?.querySelector<HTMLElement>(`.ins-wf-rows [data-span="${jump.spanId}"]`);

    if (!row) {
      return;
    }

    const still = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;

    row.scrollIntoView?.({ block: "center", behavior: still ? "auto" : "smooth" });
    row.querySelector<HTMLElement>("[data-mark=span]")?.focus({ preventScroll: true });
    pulseOnce(row);
    shown.current = jump.count;
  }, [jump, runs.folds, selected]);

  /**
   * Shows a span on the waterfall (VEY-166): the Spans tab, every span above it unfolded, the row in view and pulsed,
   * and the span picked. A run inside a folded row opens that row first, in the order asked.
   */
  async function show(spanId: string, fold?: { spanId: string; order: "start" | "slowest" }) {
    setTab("spans");

    if (fold && !spans.some((span) => span.spanId === spanId && !span.fold)) {
      await runs.open(fold.spanId, fold.order);
    }

    const byId = new Map(spans.map((span) => [span.spanId, span]));
    const above = new Set<string>();

    for (
      let at = byId.get(spanId)?.parentSpanId ?? runs.find(spanId)?.parentSpanId;
      at;
      at = byId.get(at)?.parentSpanId
    ) {
      above.add(at);
    }

    setCollapsed((current) => new Set([...current].filter((id) => !above.has(id))));
    setSelected(spanId);
    setJump((current) => ({ spanId, count: (current?.count ?? 0) + 1 }));
  }
  const logsOf = (spanId: string | null) =>
    exploreWith("logs", {
      q: [termText("trace", trace.traceId), spanId ? termText("span", spanId) : null].filter(Boolean).join(" AND "),
      ...records.window,
    });

  return (
    <main className="cn-screen sq tr" ref={screen}>
      <ScreenBar
        trail={[
          { label: "Traces", to: carryTime(explorePath("traces"), params) },
          { label: trace.traceId.slice(0, 8) },
        ]}
        view
      />
      <div className="sq-head">
        <BlockArt kind="trace" tone={failed ? "bad" : "ok"} size="medium" />
        <div className="tr-head-text">
          <h1>
            {root.name}
            <span className={failed ? "cn-pill bad" : "cn-pill ok"}>{failed ? "Failed" : "OK"}</span>
          </h1>
          <p className="sq-facts tr-facts">
            <span className="mono" title={trace.traceId}>
              {shortTraceId(trace.traceId)}
            </span>
            <span title={formatInstant(summary.start)}>Started {dayAndClock(summary.start)}</span>
            <span>{formatDuration(summary.durationMs)}</span>
            <span>{summary.services.map((share) => share.service).join(" → ")}</span>
          </p>
        </div>
        <div className="cn-head-actions tr-actions">
          <Link className="cn-button" to={logsOf(null)}>
            <ConsoleIcon name="logs" />
            {records.logs === null ? "Logs" : `${formatCount(records.logs.length)} logs`}
          </Link>
          <Link className="cn-button" to={serviceOfSpan(root, params)}>
            <ConsoleIcon name="services" />
            Open {root.service}
          </Link>
          <button
            type="button"
            className="cn-button"
            onClick={() => {
              void navigator.clipboard?.writeText(window.location.href);
              setCopied(true);
            }}
          >
            {copied ? "Link copied" : "Copy link"}
          </button>
        </div>
      </div>

      {error && (
        <p className="cn-error" role="alert">
          Could not refresh: {error}
        </p>
      )}

      <section className="sq-figures tr-figures" aria-label="Figures">
        <SqlFigure
          label="Duration"
          value={formatDuration(summary.durationMs)}
          detail="from the first span to the last"
          tone={failed ? "bad" : undefined}
          help="How long the request took: from the start of its first span to the end of its last, as far as its spans have arrived."
        />
        <SqlFigure
          label="Spans"
          value={formatCount(summary.spans)}
          detail={`${summary.services.length} ${summary.services.length === 1 ? "service" : "services"} · ${traceLevels(spans)} levels`}
          help="The steps of the request that have arrived, how many services sent them, and how deep they nest. Each span is one piece of work, such as answering a call or running a query."
        />
        <SqlFigure
          label="Errors"
          value={formatCount(summary.failed)}
          detail={exception ? `${exception.type} in ${exception.service}` : "no span failed"}
          tone={failed ? "bad" : undefined}
          help="Spans that ended in an error, and the exception of the one where the failure most likely began: the deepest failed span, which the server names."
        />
        <SqlFigure
          label="Critical path"
          value={critical.share === null ? "—" : `${Math.round(critical.share * 100)}%`}
          detail={
            critical.spans.length === 1
              ? `in ${critical.spans[0]?.name ?? "one span"}`
              : `in the ${critical.spans.length} spans it waited on`
          }
          help="The share of the trace's duration taken by the spans at the end of its critical path: the chain each step waited on. Making those faster makes the request faster."
        />
      </section>

      {summary.missingParents > 0 && (
        <p className="tr-notice" role="status">
          <b>Part of this trace has not arrived.</b>{" "}
          {summary.missingParents === 1 ? "1 span" : `${summary.missingParents} spans`} of{" "}
          {summary.missingParentServices.join(", ")} point to a parent Veyra never received. It may still arrive, or its
          service did not sample it.
        </p>
      )}

      {/* An N+1 (VEY-99): one statement run again and again under one span; the card says how to fix it (VEY-166). */}
      <NPlusOneCards trace={trace} root={root} onShow={(spanId, fold) => void show(spanId, fold)} />

      <div className="cn-tabs tr-tabs" role="tablist" aria-label="Trace">
        <button type="button" role="tab" aria-selected={tab === "spans"} onClick={() => setTab("spans")}>
          Spans
        </button>
        <button type="button" role="tab" aria-selected={tab === "logs"} onClick={() => setTab("logs")}>
          Logs of this trace{records.logs !== null && <small>{formatCount(records.logs.length)}</small>}
        </button>
        {advanced && (
          <button type="button" role="tab" aria-selected={tab === "attributes"} onClick={() => setTab("attributes")}>
            Attributes
          </button>
        )}
      </div>

      {(tab === "spans" || (tab === "attributes" && !advanced)) && (
        <div className="sq-row tr-main" role="tabpanel" aria-label="Spans">
          <TraceWaterfall
            trace={trace}
            selected={selected}
            errorsOnly={errorsOnly}
            collapsed={collapsed}
            runs={runs}
            zoom={view.zoom}
            onZoom={view.setZoom}
            onSelect={setSelected}
            onToggle={(spanId) =>
              setCollapsed((current) => {
                const next = new Set(current);

                if (!next.delete(spanId)) {
                  next.add(spanId);
                }

                return next;
              })
            }
            onErrorsOnly={onErrorsOnly}
          />
          <div className="tr-side">
            {selectedSpan && (
              <SpanPanel
                span={selectedSpan}
                traceStart={bounds.start}
                logs={records.spanLogs}
                logsLink={logsOf(selectedSpan.spanId)}
                serviceLink={serviceOfSpan(selectedSpan, params)}
                routeLink={routeOfSpan(selectedSpan, params)}
                lead={(key, value) => attributeHref(key, value, params, bounds)}
              />
            )}
            <Services trace={trace} params={params} />
          </div>
        </div>
      )}

      {tab === "logs" && (
        <section className="cn-card" role="tabpanel" aria-labelledby="tr-records">
          <header>
            <h2 id="tr-records">Logs of this trace</h2>
            <HelpTip label="Logs of this trace">
              The log records that carry this trace&apos;s ID, oldest first, each with the span it was written in. The
              server finds them from a minute before the trace to a minute after it.
            </HelpTip>
            <Link className="cn-meta" to={logsOf(null)}>
              Open in Logs →
            </Link>
          </header>
          <Records logs={records.logs} spans={spans} onSpan={(spanId) => void show(spanId)} />
        </section>
      )}

      {tab === "attributes" && advanced && (
        <section className="cn-card" role="tabpanel" aria-labelledby="tr-resource">
          <header>
            <h2 id="tr-resource">Resource of {root.service}</h2>
            <HelpTip label="Resource">
              What sent the trace&apos;s first span, the same for everything that process sends: service.name, its
              version, host.name, and the like. The OpenTelemetry SDK or the Collector sets them.
            </HelpTip>
          </header>
          <div className="sq-pad">
            <Attributes values={root.resourceAttributes} />
            {root.attributesHidden && <AttributesHiddenNote />}
          </div>
        </section>
      )}
    </main>
  );
}

/** Props for {@link SpanPanel}. */
interface SpanPanelProps {
  /** The span. */
  span: TraceSpan;
  /** When the trace started, in milliseconds since the epoch. */
  traceStart: number;
  /** The span's own records; null while they load. */
  logs: LogEntry[] | null;
  /** The Log explorer with the span's records. */
  logsLink: string;
  /** The page of the service that sent the span. */
  serviceLink: string;
  /** The page of the route a server span answered, listing the requests like it, or null. */
  routeLink: string | null;
  /** Where an attribute's value leads: the logs that carry it, or null for a hidden value. */
  lead: (key: string, value: string) => string | null;
}

/**
 * The chosen span beside the waterfall (VEY-181 sketch a3): its facts, every attribute with each value opening the logs
 * that carry it, its exception, its service, the route it answered, and a link to its records.
 */
function SpanPanel({ span, traceStart, logs, logsLink, serviceLink, routeLink, lead }: SpanPanelProps) {
  const exception = span.events.find((event) => event.name === "exception");
  const failed = span.status === "Error";

  return (
    <section className="cn-card" aria-labelledby="tr-span">
      <header>
        <h2 id="tr-span">{span.name}</h2>
        <HelpTip label="Selected span">
          The span picked on the waterfall: the service that sent it, what kind of step it was, when it started after
          the trace began, how long it took, how it ended, and the attributes its instrumentation recorded.
        </HelpTip>
        <span className="cn-meta">selected span</span>
      </header>
      <div className="sq-pad">
        <dl className="tr-kv">
          <dt>Service</dt>
          <dd>
            <Link to={serviceLink}>{span.service}</Link>
          </dd>
          <dt>Kind</dt>
          <dd>{span.kind}</dd>
          <dt>Started</dt>
          <dd>+{formatDuration(startOf(span) - traceStart)}</dd>
          <dt>Duration</dt>
          <dd>{formatDuration(span.durationMs)}</dd>
          <dt>Status</dt>
          <dd className={failed ? "cn-bad" : undefined}>{failed ? "Error" : span.status === "Ok" ? "OK" : "Unset"}</dd>
        </dl>
        <SpanAttributes attributes={span.attributes} lead={lead} />
        {(exception || (failed && span.statusMessage)) && (
          <div className="tr-banner" role="note">
            <b>{exception?.attributes["exception.type"] ?? "Error"}</b>
            <small>
              <SensitiveText value={exception?.attributes["exception.message"] ?? span.statusMessage} />
            </small>
          </div>
        )}
        {/* The server kept only what says what sent the span and where it ran (ADR 0047). */}
        {span.attributesHidden && <AttributesHiddenNote />}
      </div>
      <footer>
        {routeLink ? (
          <Link className="link-button" to={routeLink}>
            Requests like it →
          </Link>
        ) : (
          <span>Logs of this span</span>
        )}
        <Link className="link-button" to={logsLink}>
          {logs === null ? "Logs →" : `${formatCount(logs.length)} ${logs.length === 1 ? "log" : "logs"} →`}
        </Link>
      </footer>
    </section>
  );
}

/** One attribute as a row of a list of facts. */
function AttributeRow({ name, value }: { name: string; value: string }) {
  return (
    <>
      <dt>{name}</dt>
      <dd className="mono">{value}</dd>
    </>
  );
}

/** Attributes as a list of facts, in the order the server sent them. */
function Attributes({ values }: { values: Record<string, string> }) {
  const entries = Object.entries(values);

  if (entries.length === 0) {
    return <p className="sq-muted">None were sent.</p>;
  }

  return (
    <dl className="tr-kv">
      {entries.map(([key, value]) => (
        <AttributeRow key={key} name={key} value={value} />
      ))}
    </dl>
  );
}

/** The columns of the services of a trace. */
const serviceColumns: TableColumn<Trace["summary"]["services"][number]>[] = [
  { key: "service", title: "Service", main: true, cell: (share) => share.service },
  { key: "spans", title: "Spans", align: "end", cell: (share) => formatCount(share.spans) },
];

/** The services of the trace with their spans, most first, as the server counted them; each opens its page. */
function Services({ trace, params }: { trace: Trace; params: URLSearchParams }) {
  return (
    <section className="cn-card" aria-labelledby="tr-trace-services">
      <header>
        <h2 id="tr-trace-services">Services in this trace</h2>
        <HelpTip label="Services in this trace">
          The services that sent spans of this trace, with how many each sent, as the server counted every span of the
          trace. Open one for its page, in the same range.
        </HelpTip>
      </header>
      <DataTable
        label="Services in this trace"
        columns={serviceColumns}
        rows={trace.summary.services}
        rowKey={(share) => share.service}
        sort={null}
        row={(share) => ({
          href: carryTime(`/services/${encodeURIComponent(share.service)}`, params),
          says: "Click to open the service",
        })}
      />
    </section>
  );
}

/** Props for {@link Records}. */
interface RecordsProps {
  /** The trace's records, oldest first; null while they load. */
  logs: LogEntry[] | null;
  /** The spans, to name each record's span. */
  spans: TraceSpan[];
  /** Picks a record's span on the waterfall. */
  onSpan: (spanId: string) => void;
}

/** The trace's records, oldest first, each naming the span it was written in. */
function Records({ logs, spans, onSpan }: RecordsProps) {
  if (logs === null) {
    return <p className="cn-empty">Reading the records…</p>;
  }

  if (logs.length === 0) {
    return <p className="cn-empty">No log record names this trace.</p>;
  }

  return (
    <ul className="tr-logs">
      {logs.map((log) => {
        const span = spans.find((candidate) => candidate.spanId === log.spanId);

        return (
          <li key={log.id}>
            <span className="mono sq-muted">{formatTime(log.timestamp)}</span>
            <span className={`cn-level ${log.severity.toLowerCase()}`}>{levelName[log.severity]}</span>
            <span>
              <SensitiveText value={log.body} />
            </span>
            {span ? (
              <button type="button" className="link-button" onClick={() => onSpan(span.spanId)}>
                {span.service} · {span.name}
              </button>
            ) : (
              <span className="sq-muted">{log.serviceName}</span>
            )}
          </li>
        );
      })}
    </ul>
  );
}
