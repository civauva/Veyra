/*
 * What a failed trace tells (VEY-217): the request as it was asked, the span that carries the error, where the database
 * it called runs, the service's own frames of the error, and the moment the caller cancelled. The trace's screens draw
 * it; the words of what it means and how to fix it come from the server's catalogue (ADR 0062).
 */
import type { LogEntry, Trace, TraceDiagnosis, TraceSpan } from "../api/types";
import { parseStackTrace, type StackFrame } from "../logs/stackTrace";
import { formatMs, type StripFlag, type StripPhase, type StripSpan } from "../ui/instruments";
import { startOf } from "./traceMath";

/** The catalogue entry of a request its caller cancelled, whose query SQL Server stopped (error 3980). */
export const requestCancelledId = "sqlserver-request-cancelled";

/** The routes ASP.NET Core and other frameworks answer a failed request with, re-running it on the error page. */
const errorRoutes = /^\/?(error|errors?\/\d*|home\/error)$/i;

/** Host names and addresses that mean the machine of the caller itself. */
const loopback = /^(localhost|\.|\(local\)|127(\.\d{1,3}){3}|::1|\[::1\])$/i;

/** The engines a database span names, as people call them. */
const engines: Record<string, string> = {
  "microsoft.sql_server": "SQL Server",
  mssql: "SQL Server",
  postgresql: "PostgreSQL",
  mysql: "MySQL",
  mariadb: "MariaDB",
  oracle: "Oracle",
  "oracle.db": "Oracle",
  sqlite: "SQLite",
  mongodb: "MongoDB",
  redis: "Redis",
};

/** Where a call went: the machine, and whether that is the caller's own. */
export interface RunsOn {
  /** The machine: the caller's host when the address is a loopback one, else the address. */
  host: string;
  /** The address the span names. */
  address: string;
  /** Whether the address is a loopback one, the caller's own machine. */
  local: boolean;
}

/** The database a span called. */
export interface DatabaseCall {
  /** The engine, as "SQL Server". */
  engine: string;
  /** The database, or null when the span names none. */
  name: string | null;
  /** What it ran, in its shortest form, or null. */
  statement: string | null;
}

/** What a trace tells, for its "What happened" card. */
export interface TraceStory {
  /** The request as it was asked, as "GET /api/global-search". */
  title: string;
  /** The HTTP status the request answered, or null. */
  status: number | null;
  /** Whether the framework's error page answered it, so its route names the error page and not the request. */
  errorPage: boolean;
  /** What called the service: "Browser" when a browser did, else "Caller". */
  caller: string;
  /** What the server knows of the error, or null. */
  diagnosis: TraceDiagnosis | null;
  /** The span that carries the error, or null when nothing failed. */
  failed: TraceSpan | null;
  /** When the caller cancelled the request, in milliseconds after the trace started, or null. */
  cancelledAtMs: number | null;
  /** The log line with the error, or null. */
  line: LogEntry | null;
  /** The service's own frames of the error, innermost first. */
  frames: StackFrame[];
}

/**
 * The request as it was asked. A request the error page answered names the error page as its route, so its method and
 * its path stand in for it.
 *
 * @param root - The request's span.
 * @returns Its title.
 */
export function requestTitle(root: TraceSpan): string {
  const route = root.attributes["http.route"];
  const path = root.attributes["url.path"] ?? root.attributes["http.target"];
  const method = root.attributes["http.request.method"] ?? root.attributes["http.method"];

  if (path && (!route || errorRoutes.test(route))) {
    return method ? `${method} ${path}` : path;
  }

  return root.name;
}

/**
 * Where a span's call went (ADR 0068): a loopback address is the caller's own machine, named as its host.
 *
 * @param span - The client span.
 * @param caller - The span of the service that made the call, for its host.
 * @returns The machine, or null when the span names no address.
 */
export function runsOn(span: TraceSpan, caller: TraceSpan): RunsOn | null {
  const address = span.attributes["server.address"] ?? span.attributes["net.peer.name"];

  if (!address) {
    return null;
  }

  const local = loopback.test(address);
  const host = span.host ?? caller.host ?? caller.resourceAttributes["host.name"];

  return { host: local && host ? host : address, address, local };
}

/**
 * The database a span called, in the current conventions or the older ones.
 *
 * @param span - The span.
 * @returns The database, or null for a span that ran no query.
 */
export function databaseOf(span: TraceSpan): DatabaseCall | null {
  const system = span.attributes["db.system.name"] ?? span.attributes["db.system"];

  if (!system) {
    return null;
  }

  return {
    engine: engines[system.toLowerCase()] ?? system,
    name: span.attributes["db.namespace"] ?? span.attributes["db.name"] ?? null,
    statement:
      span.attributes["db.query.summary"] ??
      span.attributes["db.operation.name"] ??
      span.attributes["db.query.text"] ??
      span.attributes["db.statement"] ??
      null,
  };
}

/**
 * The service's own frames of the error: from the stack of the first line that has one, or else of a span's exception.
 *
 * @param lines - The trace's log lines, oldest first.
 * @param spans - The trace's spans.
 * @returns The frames with a file and a line, outermost call last, at most four.
 */
export function errorFrames(lines: readonly LogEntry[], spans: readonly TraceSpan[]): StackFrame[] {
  const stacks = [
    ...lines.map((line) => line.attributes["exception.stacktrace"]),
    ...spans.flatMap((span) =>
      span.events.filter((one) => one.name === "exception").map((one) => one.attributes["exception.stacktrace"]),
    ),
  ];

  for (const stack of stacks) {
    const frames = parseStackTrace(stack ?? "").filter(
      (part): part is StackFrame => part.kind === "frame" && part.own && part.place !== null,
    );

    if (frames.length > 0) {
      return frames.slice(0, 4);
    }
  }

  return [];
}

/**
 * What a trace tells, for its "What happened" card.
 *
 * @param trace - The trace.
 * @param lines - Its log lines, oldest first; empty while they load.
 * @returns The story.
 */
export function storyOf(trace: Trace, lines: readonly LogEntry[]): TraceStory {
  const { spans, summary } = trace;
  const root = spans.find((span) => span.parentSpanId === null) ?? spans[0];
  const diagnosis = summary.diagnosis ?? null;
  const failedId = diagnosis?.spanId ?? summary.cause;
  const failed = spans.find((span) => span.spanId === failedId) ?? null;
  const status = Number(root?.attributes["http.response.status_code"] ?? root?.attributes["http.status_code"]);
  const route = root?.attributes["http.route"];
  const begin = Date.parse(summary.start);
  const cancelled = diagnosis?.id === requestCancelledId && failed !== null;
  const line =
    lines.find((one) => one.severity === "Error" || one.severity === "Fatal") ??
    lines.find((one) => one.attributes["exception.type"]) ??
    null;

  return {
    title: root ? requestTitle(root) : "",
    status: Number.isFinite(status) && status > 0 ? status : null,
    errorPage: route !== undefined && errorRoutes.test(route),
    caller: root?.attributes["user_agent.original"] ? "Browser" : "Caller",
    diagnosis,
    failed,
    cancelledAtMs: cancelled ? Math.round(startOf(failed) + failed.durationMs - begin) : null,
    line,
    frames: errorFrames(line ? [line, ...lines] : lines, spans),
  };
}

/**
 * Where a span ran, as its lane on a timeline: the database's engine for a query, else the service.
 *
 * @param span - The span.
 * @returns The lane's name.
 */
export function laneOf(span: TraceSpan): string {
  return databaseOf(span)?.engine ?? span.service;
}

/** The failure drawn small: what {@link storyStrip} gives a {@link SpanStrip}. */
export interface StoryStrip {
  /** The strip's heading, as "When it was cancelled". */
  caption: string;
  /** The request and the failed call under it. */
  spans: StripSpan[];
  /** The moment the caller cancelled, when it did. */
  flags: StripFlag[];
}

/**
 * The failure drawn small (VEY-217): the request in its lane, as its own work, the time it waited on the failed call,
 * and the time after it until it answered; the failed call in its own lane under it, with its time and its error; and
 * the moment the caller cancelled.
 *
 * @param trace - The trace.
 * @param story - What it tells.
 * @returns The heading, the spans, and the flags of a {@link SpanStrip}.
 */
export function storyStrip(trace: Trace, story: TraceStory): StoryStrip {
  const root = trace.spans.find((span) => span.parentSpanId === null) ?? trace.spans[0];
  const caption = story.cancelledAtMs === null ? "When it failed" : "When it was cancelled";

  if (!root) {
    return { caption, spans: [], flags: [] };
  }

  const failed = story.failed && story.failed !== root ? story.failed : null;
  const rootStart = startOf(root);
  const rootEnd = rootStart + root.durationMs;
  const failedStart = failed ? startOf(failed) : rootEnd;
  const failedEnd = failed ? failedStart + failed.durationMs : rootEnd;
  const before = failedStart - rootStart;
  const after = rootEnd - failedEnd;
  const where = root.attributes["http.route"] || root.attributes["url.path"] ? "the API" : root.service;
  const database = failed ? databaseOf(failed) : null;
  const called = database ? database.engine.replace(/ Server$/, "") : (failed?.service ?? "");
  const phases: StripPhase[] = failed
    ? [
        ...(before >= 1
          ? [
              {
                start: root.start,
                durationMs: Math.round(before),
                label: `in ${where} · ${formatMs(before)}`,
                kind: "own" as const,
              },
            ]
          : []),
        { start: failed.start, durationMs: failed.durationMs, label: `waiting on ${called}`, kind: "wait" },
        ...(after >= 1 && root.status === "Error"
          ? [
              {
                start: new Date(failedEnd).toISOString(),
                durationMs: Math.round(after),
                label: story.status ? `→ ${story.status}` : "failing",
                kind: "error" as const,
              },
            ]
          : []),
      ]
    : [];
  const spans: StripSpan[] = [
    {
      id: root.spanId,
      name: story.title,
      role: "Request",
      lane: root.service,
      start: root.start,
      durationMs: root.durationMs,
      failed: !failed && root.status === "Error",
      phases,
    },
    ...(failed
      ? [
          {
            id: failed.spanId,
            name: database?.statement ?? failed.name,
            role: database ? "Query" : "Call",
            lane: laneOf(failed),
            words: `${formatMs(failed.durationMs)} · ${errorCode(story, failed)}`,
            parent: root.spanId,
            start: failed.start,
            durationMs: failed.durationMs,
            failed: true,
          },
        ]
      : []),
  ];
  const begin = Date.parse(trace.summary.start);
  const flags: StripFlag[] =
    story.cancelledAtMs === null
      ? []
      : [
          {
            id: "cancel",
            at: new Date(begin + story.cancelledAtMs).toISOString(),
            label: `Cancelled at ${formatMs(story.cancelledAtMs)} by the caller`,
            tone: "warning",
          },
        ];

  return { caption, spans, flags };
}

/**
 * The error of a failed call in a word or a number, as "3980" for a cancelled SQL Server batch, the database's own
 * code, the exception's short type, or "failed".
 *
 * @param story - What the trace tells.
 * @param failed - The failed span.
 * @returns The words.
 */
export function errorCode(story: TraceStory, failed: TraceSpan): string {
  const exception = failed.events.find((one) => one.name === "exception")?.attributes["exception.type"];
  const code = failed.attributes["db.response.status_code"] ?? failed.attributes["error.type"];

  if (story.diagnosis?.id === requestCancelledId) {
    return "3980";
  }

  if (code) {
    return code;
  }

  return exception ? (exception.split(".").pop() ?? exception) : "failed";
}
