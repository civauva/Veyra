import { useEffect, useMemo, useRef, useState } from "react";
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
import { useStatementTraces, useTrace, useTraceRecords } from "../../../traces/useTrace";
import { databaseOf, requestCancelledId, runsOn, storyOf } from "../../../traces/traceStory";
import type { TraceDiagnosis } from "../../../api/types";
import { HelpTip } from "../../../ui/HelpTip";
import { ScreenBar } from "../../../ui/ScreenBar";
import { BlockArt } from "../../../ui/BlockArt";
import { isHidden } from "../../../ui/hidden";
import { pulseOnce } from "../../../ui/useHashPulse";
import { useViewMode } from "../../../ui/ViewToggle";
import { ConsoleIcon } from "../ConsoleIcon";
import { SqlFigure } from "../database/sqlParts";
import "./consoleTraces.css";
import { AttributesHiddenNote, SensitiveText } from "../../../ui/HiddenValue";
import { useAssistantPage } from "../../../assistant";
import { traceAssistant } from "./ConsoleTrace.assistant";
import { NPlusOneCards } from "./NPlusOneCards";
import { TraceStoryCard } from "./TraceStoryCard";
import { TimeSplitCard } from "./TimeSplitCard";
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

  useAssistantPage(traceAssistant, trace.data, null);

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
  const story = useMemo(() => storyOf(trace, records.logs ?? []), [trace, records.logs]);
  const errorLines = exploreWith("logs", {
    q: [termText("trace", trace.traceId), termText("level", "error", ">=")].join(" AND "),
    ...records.window,
  });
  const logsOf = (spanId: string | null) =>
    exploreWith("logs", {
      q: [termText("trace", trace.traceId), spanId ? termText("span", spanId) : null].filter(Boolean).join(" AND "),
      ...records.window,
    });

  return (
    <main className="cn-screen sq tr" ref={screen} data-view={mode}>
      <ScreenBar
        trail={[
          { label: "Traces", to: carryTime(explorePath("traces"), params) },
          { label: trace.traceId.slice(0, 8) },
        ]}
        view
      />
      <div className="sq-head" data-assistant-part="state">
        <BlockArt kind="trace" tone={failed ? "bad" : "ok"} size="medium" />
        <div className="tr-head-text">
          <h1 title={story.title === root.name ? undefined : root.name}>
            {story.title || root.name}
            <span className={failed ? "cn-pill bad" : "cn-pill ok"}>
              {failed ? (story.status ? `Failed · ${story.status}` : "Failed") : "OK"}
            </span>
          </h1>
          <p className="sq-facts tr-facts">
            {story.cancelledAtMs !== null && <span className="tr-chip warn">Cancelled by the caller</span>}
            {story.errorPage && <span className="tr-chip">answered by the error page</span>}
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

      <section className="sq-figures tr-figures" aria-label="Figures" data-assistant-part="figures">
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

      {/* Where the time went (ADR 0086): from the click to the screen, by layer. */}
      <TimeSplitCard
        trace={trace}
        root={root}
        path={view.drill}
        onPath={view.setDrill}
        onSpan={(spanId) => void show(spanId)}
      />

      {failed && (
        <TraceStoryCard
          trace={trace}
          root={root}
          story={story}
          errorLines={errorLines}
          onSpan={(spanId) => void show(spanId)}
        />
      )}

      {/* An N+1 (VEY-99): one statement run again and again under one span; the card says how to fix it (VEY-166). */}
      <NPlusOneCards trace={trace} root={root} onShow={(spanId, fold) => void show(spanId, fold)} />

      <div className="cn-tabs tr-tabs" role="tablist" aria-label="Trace" data-assistant-part="tabs">
        <button type="button" role="tab" aria-selected={tab === "spans"} onClick={() => setTab("spans")}>
          Spans
        </button>
        {/* The trace's log lines are a listing, so Simple leaves them to Advanced (VEY-242). */}
        <button
          type="button"
          role="tab"
          className="advanced-only"
          aria-selected={tab === "logs"}
          onClick={() => setTab("logs")}
        >
          Logs of this trace{records.logs !== null && <small>{formatCount(records.logs.length)}</small>}
        </button>
        {advanced && (
          <button type="button" role="tab" aria-selected={tab === "attributes"} onClick={() => setTab("attributes")}>
            Attributes
          </button>
        )}
      </div>

      {/* Simple has only the Spans tab, so a tab Advanced left open shows the spans there. */}
      {(tab === "spans" || !advanced) && (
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
            moments={
              story.cancelledAtMs === null
                ? []
                : [
                    {
                      at: bounds.start + story.cancelledAtMs,
                      label: `Cancelled at ${formatDuration(story.cancelledAtMs)} by the caller`,
                      tone: "warning",
                    },
                  ]
            }
          />
          <div className="tr-side">
            {selectedSpan && (
              <SpanPanel
                span={selectedSpan}
                root={root}
                diagnosis={story.diagnosis?.spanId === selectedSpan.spanId ? story.diagnosis : null}
                window={bounds}
                params={params}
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

      {tab === "logs" && advanced && (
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
  /** The request's own span, whose host a loopback address names. */
  root: TraceSpan;
  /** What the span's error means, when the trace's diagnosis comes from it; else null. */
  diagnosis: TraceDiagnosis | null;
  /** When the trace started and ended, in milliseconds since the epoch, for the traces like it. */
  window: { start: number; end: number };
  /** The trace's address, for the range of the links. */
  params: URLSearchParams;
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

/** The hours around a trace in which the traces like one of its spans are counted. */
const aroundMs = 60 * 60_000;

/**
 * The chosen span beside the waterfall (VEY-181 sketch a3): its facts, every attribute with each value opening the
 * traces that carry it, its exception, its service, the route it answered, and a link to its records. A failed query
 * also says what its error means, which database it ran on and on which machine, a loopback address named as the
 * caller's host, and how many traces ran the same statement (VEY-217).
 */
function SpanPanel({
  span,
  root,
  diagnosis,
  window,
  params,
  traceStart,
  logs,
  logsLink,
  serviceLink,
  routeLink,
  lead,
}: SpanPanelProps) {
  const exception = span.events.find((event) => event.name === "exception");
  const failed = span.status === "Error";
  const database = databaseOf(span);
  const place = runsOn(span, root);
  const around = {
    from: new Date(window.start - aroundMs).toISOString(),
    to: new Date(window.end + aroundMs).toISOString(),
  };
  // A statement the person's teams hide (ADR 0047) is neither counted nor searched for.
  const stated = span.attributes["db.query.summary"];
  const summary = stated && !isHidden(stated) ? stated : null;
  const count = useStatementTraces(summary, around);
  const statementTraces = summary
    ? exploreWith("traces", { q: termText("attribute", summary, ":", "db.query.summary"), ...around })
    : null;
  const failedTraces = carryTime(exploreWith("traces", { service: span.service, show: "failed" }), params);
  const traces = count === null ? null : `${formatCount(count.count)}${count.more ? "+" : ""}`;
  const message = exception?.attributes["exception.message"] ?? span.statusMessage;

  return (
    <section className="cn-card" aria-labelledby="tr-span" data-assistant-part="span">
      <header>
        {database && (
          <span className={failed ? "tr-span-icon bad" : "tr-span-icon"} aria-hidden="true">
            <ConsoleIcon name="database" />
          </span>
        )}
        <h2 id="tr-span">{span.name}</h2>
        <HelpTip label="Selected span">
          The span picked on the waterfall: the service that sent it, what kind of step it was, when it started after
          the trace began, how long it took, how it ended, and the attributes its instrumentation recorded.
        </HelpTip>
        <span className="cn-meta">selected span</span>
      </header>
      <div className="sq-pad">
        {diagnosis && (
          <a
            className="tr-span-banner"
            href="#tr-story"
            onClick={(event) => {
              const card = document.getElementById("tr-story");

              if (card) {
                event.preventDefault();
                card.scrollIntoView?.({ block: "start", behavior: "smooth" });
                pulseOnce(card);
              }
            }}
          >
            <b>
              {diagnosis.id === requestCancelledId
                ? "Error 3980 · batch aborted, cancelled by the client"
                : diagnosis.headline}
            </b>
            <span>What it means ↑</span>
          </a>
        )}
        {(database || place) && (
          <div className="tr-span-tiles">
            {database && (
              <div className="tr-span-tile">
                <small>Database</small>
                <b>{database.name ?? database.engine}</b>
                <span>{database.engine}</span>
              </div>
            )}
            {place && (
              <div className="tr-span-tile">
                <small>Runs on</small>
                <b>{place.host}</b>
                <span>{place.local ? `${place.address}: ${root.service}'s own machine` : place.address}</span>
              </div>
            )}
            {statementTraces && (
              <Link className="tr-span-tile" to={statementTraces}>
                <small>This statement</small>
                <b>{traces === null ? "…" : `${traces} traces`}</b>
                <span>in the two hours around it</span>
              </Link>
            )}
          </div>
        )}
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
          <figure className="tr-banner" role="note">
            <figcaption>{exception?.attributes["exception.type"] ?? "Its message"}</figcaption>
            <blockquote className="mono">
              <SensitiveText value={message} />
            </blockquote>
          </figure>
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
        {statementTraces && (
          <Link className="link-button" to={statementTraces}>
            Traces with this statement{traces === null ? "" : ` · ${traces}`} →
          </Link>
        )}
        {failed && (
          <Link className="link-button" to={failedTraces}>
            Failed traces of {span.service} →
          </Link>
        )}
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

/**
 * The services of the trace with their spans, most first, as the server counted them; each opens its page. It is an
 * inventory, so only Advanced shows it (VEY-242); the head already names the services the request passed.
 */
function Services({ trace, params }: { trace: Trace; params: URLSearchParams }) {
  return (
    <section className="cn-card advanced-only" aria-labelledby="tr-trace-services">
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
