// The OpenTelemetry JavaScript web SDK for the Blazor sample, bundled into wwwroot/js/otel.js by `npm run build`.
// It is the standard SDK, set up to send little (ADR 0038): errors as log records, traces only for failed or slow API
// calls, and Web Vitals as histograms. Veyra removes personal data again on its side, whatever arrives.
import { context, logs, metrics, propagation, SeverityNumber, SpanStatusCode, trace } from "@opentelemetry/api";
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
  /** Veyra's browser endpoint, such as https://veyra.example.com/browser/v1. */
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
 * never leave the browser; each still carried traceparent, so a problem's span joins the API's own trace.
 */
class ProblemSpanProcessor implements SpanProcessor {
  constructor(
    private readonly next: SpanProcessor,
    private readonly slowMilliseconds: number,
  ) {}

  onStart(span: Span, parentContext: Context): void {
    this.next.onStart(span, parentContext);
  }

  onEnd(span: ReadableSpan): void {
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
  // Veyra sets service.name and the environment from the key; these only describe the app.
  const resource = resourceFromAttributes({
    "service.name": "browser",
    ...(options.version ? { "service.version": options.version } : {}),
  });

  context.setGlobalContextManager(new StackContextManager());
  propagation.setGlobalPropagator(new W3CTraceContextPropagator());

  const spans = new BatchSpanProcessor({
    exporter: new OTLPTraceExporter({ url: `${options.endpoint}/traces`, headers }),
  });
  trace.setGlobalTracerProvider(
    new TracerProvider({ resource, spanProcessors: [new ProblemSpanProcessor(spans, options.slowMilliseconds)] }),
  );

  logs.setGlobalLoggerProvider(
    new LoggerProvider({
      resource,
      processors: [
        new BatchLogRecordProcessor({ exporter: new OTLPLogExporter({ url: `${options.endpoint}/logs`, headers }) }),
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
            url: `${options.endpoint}/metrics`,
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
        ignoreUrls: [options.endpoint],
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
    /** What Blazor calls: start, log for its errors, and setPage on every navigation. */
    veyraTelemetry: { start: typeof start; log: typeof log; setPage: typeof setPage };
  }
}

window.veyraTelemetry = { start, log, setPage };

// An app with a bundler of its own imports these instead of using the global (docs/integrations/browser-apps.md).
export { reportError, setPage, start };
