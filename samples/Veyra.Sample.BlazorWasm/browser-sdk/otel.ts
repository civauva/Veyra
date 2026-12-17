// The OpenTelemetry JavaScript web SDK for the Blazor sample, bundled into wwwroot/js/otel.js by `npm run build`.
// It is the standard SDK, set up to send little (ADR 0038): errors as log records, traces only for failed or slow API
// calls, and Web Vitals as histograms. Veyra removes personal data again on its side, whatever arrives.
// trackAction makes a click a span from the click to the first paint (ADR 0086); a share of each action's clicks is
// traced, at the rate Veyra serves, with the clicks its catch rules ask for.
import { context, logs, metrics, propagation, SeverityNumber, SpanKind, SpanStatusCode, trace } from "@opentelemetry/api";
import type { Context } from "@opentelemetry/api";
import { hrTimeToMilliseconds, W3CTraceContextPropagator } from "@opentelemetry/core";
import { OTLPLogExporter } from "@opentelemetry/exporter-logs-otlp-http";
import { AggregationTemporalityPreference, OTLPMetricExporter } from "@opentelemetry/exporter-metrics-otlp-http";
import { OTLPTraceExporter } from "@opentelemetry/exporter-trace-otlp-http";
import { registerInstrumentations } from "@opentelemetry/instrumentation";
import { FetchInstrumentation } from "@opentelemetry/instrumentation-fetch";
import { resourceFromAttributes } from "@opentelemetry/resources";
import { BatchLogRecordProcessor, LoggerProvider } from "@opentelemetry/sdk-logs";
import { MeterProvider, PeriodicExportingMetricReader } from "@opentelemetry/sdk-metrics";
import {
  BatchSpanProcessor,
  StackContextManager,
  TracerProvider,
  type ReadableSpan,
  type Span,
  type SpanProcessor,
} from "@opentelemetry/sdk-trace";
import { onCLS, onINP, onLCP, onTTFB, type Metric } from "web-vitals";

/** What Program.cs passes to start. */
interface Options {
  /**
   * Veyra's address, such as https://veyra.example.com: the one the servers use, since Veyra tells a browser by its key
   * (ADR 0087). An older `…/browser/v1` still works.
   */
  endpoint: string;
  /** The browser app's send key from Settings → Browser apps. */
  key: string;
  /** The app's version, sent as service.version. */
  version?: string;
  /** Calls at least this long are sent even when they succeed. */
  slowMilliseconds: number;
}

/**
 * Passes on only the spans of problems: failed calls, answers of 500 and above, and slow calls. Successful calls
 * never leave the browser; each still carried traceparent, so a problem's span joins the API's own trace. The spans
 * of a click (ADR 0086) wait for the click to end, and leave together when it is kept.
 */
class ProblemSpanProcessor implements SpanProcessor {
  /** The spans of the clicks still open, by trace. */
  private readonly waiting = new Map<string, ReadableSpan[]>();

  constructor(
    private readonly next: SpanProcessor,
    private readonly slowMilliseconds: number,
  ) {}

  onStart(span: Span, parentContext: Context): void {
    this.next.onStart(span, parentContext);
  }

  onEnd(span: ReadableSpan): void {
    const traceId = span.spanContext().traceId;
    const click = span.attributes["veyra.action"] !== undefined && !span.parentSpanContext;

    if (click) {
      const held = this.waiting.get(traceId) ?? [];

      this.waiting.delete(traceId);

      if (span.attributes["veyra.sample.reason"] !== undefined) {
        [...held, span].forEach((one) => this.next.onEnd(one));
      }

      return;
    }

    const held = this.waiting.get(traceId);

    if (held) {
      held.push(span);

      return;
    }

    this.alone(span);
  }

  /** Holds the spans of a click until it ends. */
  hold(traceId: string): void {
    this.waiting.set(traceId, []);
  }

  /** A span outside any click: passed on only when it is a problem. */
  private alone(span: ReadableSpan): void {
    const status = Number(span.attributes["http.response.status_code"] ?? span.attributes["http.status_code"] ?? 0);
    const failed = span.status.code === SpanStatusCode.ERROR || status === 0 || status >= 500;
    const slow = hrTimeToMilliseconds(span.duration) >= this.slowMilliseconds;

    if (failed || slow) {
      this.next.onEnd(span);
    }
  }

  forceFlush(): Promise<void> {
    return this.next.forceFlush();
  }

  shutdown(): Promise<void> {
    return this.next.shutdown();
  }
}

/** The severity of a .NET log level. */
const severities: Record<string, SeverityNumber> = {
  Warning: SeverityNumber.WARN,
  Error: SeverityNumber.ERROR,
  Critical: SeverityNumber.FATAL,
};

let started = false;

/** The processor that holds a click's spans until the click ends. */
let problems: ProblemSpanProcessor | null = null;

/** Clicks at least this long are kept as problems. */
let slowMilliseconds = 2_000;

/**
 * Starts sending. Called once by Program.cs, before the first API call.
 *
 * @param options - Where to send, with which key.
 */
function start(options: Options): void {
  if (started) {
    return;
  }

  started = true;

  const headers = { Authorization: `Bearer ${options.key}` };
  const veyra = options.endpoint.replace(/\/+$/, "").replace(/\/browser\/v1$/, "");
  // Veyra sets service.name and the environment from the key; these only describe the app.
  const resource = resourceFromAttributes({
    "service.name": "browser",
    ...(options.version ? { "service.version": options.version } : {}),
  });

  context.setGlobalContextManager(new StackContextManager());
  propagation.setGlobalPropagator(new W3CTraceContextPropagator());

  const spans = new BatchSpanProcessor({
    exporter: new OTLPTraceExporter({ url: `${veyra}/v1/traces`, headers }),
  });
  problems = new ProblemSpanProcessor(spans, options.slowMilliseconds);
  slowMilliseconds = options.slowMilliseconds;
  trace.setGlobalTracerProvider(new TracerProvider({ resource, spanProcessors: [problems] }));
  keepCatchCode();
  void readConfig(`${veyra}/v1/config`, headers);

  logs.setGlobalLoggerProvider(
    new LoggerProvider({
      resource,
      processors: [
        new BatchLogRecordProcessor({ exporter: new OTLPLogExporter({ url: `${veyra}/v1/logs`, headers }) }),
      ],
    }),
  );

  metrics.setGlobalMeterProvider(
    new MeterProvider({
      resource,
      readers: [
        new PeriodicExportingMetricReader({
          // Every visitor sends what its page recorded since the last export; Veyra adds them up (ADR 0042).
          exporter: new OTLPMetricExporter({
            url: `${veyra}/v1/metrics`,
            headers,
            temporalityPreference: AggregationTemporalityPreference.DELTA,
          }),
          exportIntervalMillis: 60_000,
        }),
      ],
    }),
  );

  // Blazor's HttpClient runs on fetch. Calls to the app's own origin get traceparent; other hosts never do.
  // A call that never got an answer, or got a 5xx, is marked failed, so Veyra counts it as a failed span.
  registerInstrumentations({
    instrumentations: [
      new FetchInstrumentation({
        // Veyra's own endpoints, the configuration read included, are never traced.
        ignoreUrls: [new RegExp(`^${veyra.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`)],
        applyCustomAttributesOnSpan: (span, _request, result) => {
          const status = result instanceof Response ? result.status : (result.status ?? 0);

          if (status === 0 || status >= 500) {
            span.setStatus({ code: SpanStatusCode.ERROR, message: `The call failed with ${status || "no answer"}.` });
          }
        },
      }),
    ],
  });

  const logger = logs.getLogger("browser");

  window.addEventListener("error", (event) => {
    report(logger, "Error", "window", event.message, event.error);
  });

  window.addEventListener("unhandledrejection", (event) => {
    report(logger, "Error", "promise", "Unhandled promise rejection", event.reason);
  });

  watchWebVitals();
}

/** Sends a JavaScript error as a log record with its exception attributes. */
function report(
  logger: ReturnType<typeof logs.getLogger>,
  level: string,
  category: string,
  message: string,
  error: unknown,
): void {
  const exception = error instanceof Error ? error : null;

  logger.emit({
    severityNumber: severities[level] ?? SeverityNumber.ERROR,
    severityText: level,
    body: message,
    attributes: {
      "log.category": category,
      ...(exception
        ? {
            "exception.type": exception.name,
            "exception.message": exception.message,
            "exception.stacktrace": exception.stack ?? "",
          }
        : {}),
    },
  });
}

/**
 * Sends an error a framework caught, such as React's or Angular's, as an error log record.
 *
 * @param error - What was thrown.
 * @param attributes - More about where it happened, such as a component stack.
 */
function reportError(error: unknown, attributes: Record<string, string> = {}): void {
  const exception = error instanceof Error ? error : null;

  logs.getLogger("browser").emit({
    severityNumber: SeverityNumber.ERROR,
    severityText: "Error",
    body: exception?.message ?? String(error),
    attributes: {
      ...attributes,
      ...(exception
        ? {
            "exception.type": exception.name,
            "exception.message": exception.message,
            "exception.stacktrace": exception.stack ?? "",
          }
        : {}),
    },
  });
}

/** The route of the page shown, such as /vehicles/{id}, set by Blazor on every navigation; null before the first. */
let route: string | null = null;

/**
 * Names the page's route template, so Web Vitals group by page without the IDs in its path. Called by Blazor's
 * PageRoute component.
 *
 * @param template - The page's route template.
 */
function setPage(template: string): void {
  route = template;
}

/** Records LCP, INP, and TTFB in milliseconds and CLS as a score, per page: its route, else its path. */
function watchWebVitals(): void {
  const meter = metrics.getMeter("web-vitals");
  const timings = {
    LCP: meter.createHistogram("web_vitals.lcp", { unit: "ms" }),
    INP: meter.createHistogram("web_vitals.inp", { unit: "ms" }),
    TTFB: meter.createHistogram("web_vitals.ttfb", { unit: "ms" }),
    CLS: meter.createHistogram("web_vitals.cls", { unit: "1" }),
  };
  const record = (metric: Metric) => {
    const page = route ? { "url.template": route } : { "url.path": window.location.pathname };

    timings[metric.name as keyof typeof timings]?.record(metric.value, page);
  };

  onLCP(record);
  onINP(record);
  onTTFB(record);
  onCLS(record);
}

/** A catch rule as Veyra serves it (ADR 0086). */
interface CatchRule {
  id: string;
  action: string | null;
  route: string | null;
  codeHash: string | null;
  slowerThanMs: number | null;
  failedOnly: boolean;
}

/** Which clicks to trace, from GET /v1/config (ADR 0086, ADR 0087). */
interface TraceConfig {
  refreshSeconds: number;
  defaultRate: number;
  rates: Record<string, number>;
  rules: CatchRule[];
}

/** Until Veyra answers, a tenth of the clicks are traced, as Veyra does for an action it has not seen. */
let config: TraceConfig = { refreshSeconds: 60, defaultRate: 0.1, rates: {}, rules: [] };

/** Where the tab's catch code is kept: in this tab only, never sent, only its hash compared. */
const catchKey = "veyra-catch";

/** The SHA-256 hash of the tab's catch code, or null when the tab was not opened with a rule's link. */
let catchHash: string | null = null;

/** Reads which clicks to trace, again every refreshSeconds; a failed read keeps the last answer. */
async function readConfig(url: string, headers: Record<string, string>): Promise<void> {
  try {
    const response = await fetch(url, { headers });

    if (response.ok) {
      config = (await response.json()) as TraceConfig;
    }
  } catch {
    // Offline or blocked: the last answer stands.
  }

  window.setTimeout(() => void readConfig(url, headers), Math.max(15, config.refreshSeconds) * 1000);
}

/**
 * Keeps the code of a "Trace me" link in this tab and takes it out of the address, so it is not bookmarked or shared.
 */
function keepCatchCode(): void {
  const address = new URL(window.location.href);
  const code = address.searchParams.get(catchKey) ?? sessionStorage.getItem(catchKey);

  if (!code) {
    return;
  }

  sessionStorage.setItem(catchKey, code);

  if (address.searchParams.has(catchKey)) {
    address.searchParams.delete(catchKey);
    window.history.replaceState(window.history.state, "", address.toString());
  }

  void crypto.subtle.digest("SHA-256", new TextEncoder().encode(code)).then((digest) => {
    catchHash = [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  });
}

/** The rules that may catch a click of this action on this page; their time and failure are checked at its end. */
function rulesFor(action: string, page: string | null): CatchRule[] {
  return config.rules.filter(
    (rule) =>
      (rule.action === null || rule.action === action) &&
      (rule.route === null || rule.route === page) &&
      (rule.codeHash === null || rule.codeHash === catchHash),
  );
}

/** Waits for the browser to paint what the click changed: the frame after the next. */
function nextPaint(): Promise<void> {
  return new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
}

/**
 * Traces a click from the moment it happened until the screen shows its answer (ADR 0086): the API calls it makes are
 * its children, so Veyra can say how much of its time went to the browser, the network, the services, and the
 * database. A click is kept when it failed or was slow, when a catch rule asks for it, or at the rate Veyra serves
 * for its action.
 *
 * @param action - What the person did, such as "Save order". Name actions, not people or values.
 * @param work - The click's work: what it calls and changes on the page.
 * @returns What the work returns.
 */
async function trackAction<T>(action: string, work: () => Promise<T> | T): Promise<T> {
  const page = route;
  const span = trace.getTracer("veyra-actions").startSpan(action, {
    kind: SpanKind.INTERNAL,
    attributes: { "veyra.action": action, ...(page ? { "url.template": page } : {}) },
  });
  const rate = config.rates[action] ?? config.defaultRate;
  const sampled = Math.random() < rate;
  const rules = rulesFor(action, page);
  const started = performance.now();
  let failed = false;

  problems?.hold(span.spanContext().traceId);

  try {
    return await context.with(trace.setSpan(context.active(), span), work);
  } catch (error) {
    failed = true;
    span.setStatus({ code: SpanStatusCode.ERROR, message: error instanceof Error ? error.message : String(error) });
    throw error;
  } finally {
    await nextPaint();

    const took = performance.now() - started;
    const caught = rules.find(
      (rule) => (!rule.failedOnly || failed) && (rule.slowerThanMs === null || took > rule.slowerThanMs),
    );

    if (failed || took >= slowMilliseconds) {
      span.setAttribute("veyra.sample.reason", "problem");
    } else if (caught) {
      span.setAttribute("veyra.sample.reason", "catch");
    } else if (sampled) {
      span.setAttributes({ "veyra.sample.reason": "rate", "veyra.sample.rate": rate });
    }

    if (caught) {
      span.setAttribute("veyra.catch", caught.id);
    }

    span.end();
  }
}

/**
 * Hands a .NET log record to the SDK; called by BrowserTelemetryLogger.
 *
 * @param level - The .NET log level, such as Error.
 * @param category - The logger's category.
 * @param message - The formatted message.
 * @param exceptionType - The exception's type, or null.
 * @param exceptionMessage - The exception's message, or null.
 * @param stack - The exception with its .NET stack trace, or null.
 */
function log(
  level: string,
  category: string,
  message: string,
  exceptionType: string | null,
  exceptionMessage: string | null,
  stack: string | null,
): void {
  logs.getLogger("blazor").emit({
    severityNumber: severities[level] ?? SeverityNumber.INFO,
    severityText: level,
    body: message,
    attributes: {
      "log.category": category,
      ...(exceptionType ? { "exception.type": exceptionType } : {}),
      ...(exceptionMessage ? { "exception.message": exceptionMessage } : {}),
      ...(stack ? { "exception.stacktrace": stack } : {}),
    },
  });
}

declare global {
  interface Window {
    /** What Blazor calls: start, log for its errors, setPage on every navigation, and trackAction for a click. */
    veyraTelemetry: { start: typeof start; log: typeof log; setPage: typeof setPage; trackAction: typeof trackAction };
  }
}

window.veyraTelemetry = { start, log, setPage, trackAction };

// An app with a bundler of its own imports these instead of using the global (docs/integrations/browser-apps.md).
export { reportError, setPage, start, trackAction };
