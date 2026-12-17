# OTLP endpoints

Veyra receives telemetry over OTLP only: logs, metrics, and traces. The behaviour follows the
[OTLP specification](https://opentelemetry.io/docs/specs/otlp/).

## Where to send

| Transport | Address on the server | Through Caddy (TLS) |
| --- | --- | --- |
| OTLP/gRPC | `http://127.0.0.1:4317` | `https://<host>` |
| OTLP/HTTP | `http://127.0.0.1:4318/v1/logs`, `/v1/metrics`, `/v1/traces` | `https://<host>/v1/...`, the same paths |
| Browsers, OTLP/HTTP | — | The same `/v1/logs`, `/v1/traces`, `/v1/metrics` with a `vbk_` key (ADR 0087); `/browser/v1/…` still works (ADR 0038) |

Senders on the Veyra server itself, such as a Collector watching the host, can use the local ports. Everything else
goes through Caddy, so the key never travels unencrypted.

## Authentication

Every request carries an ingestion key (ADR 0008), created by an administrator under `/api/v1/ingestion-keys`:

- OTLP/HTTP: the header `Authorization: Bearer vyk_...`.
- OTLP/gRPC: the metadata `authorization: Bearer vyk_...`.

In the SDKs' environment configuration that is `OTEL_EXPORTER_OTLP_HEADERS=Authorization=Bearer%20vyk_...`.

## OTLP/HTTP: `POST /v1/logs`

- **Body.** `application/x-protobuf` or `application/json` (OTLP/JSON, with hex trace and span IDs). Add
  `Content-Encoding: gzip` for compressed bodies. At most 16 MB, also after decompression.
- **Response.** The same format as the request: an `ExportLogsServiceResponse`, with `partialSuccess` when records
  were refused.

| Status | Meaning | Sender should |
| --- | --- | --- |
| `200` | Records queued. Check `partialSuccess` for refused records. | Continue |
| `400` | The body is not a valid OTLP logs request. | Fix the sender; do not retry |
| `401` | The key is missing, unknown, revoked, or expired. | Fix the key; do not retry |
| `413` | The body is larger than 16 MB. | Send smaller batches |
| `415` | The content type is neither protobuf nor JSON. | Fix the sender |
| `429` | Too many wrong keys from this address this minute. | Fix the key; wait a minute |
| `503` | Veyra is busy; see `Retry-After`. | Retry with back-off |

## OTLP/HTTP: `POST /v1/metrics`

The same bodies, statuses, and limits as `/v1/logs`, with an `ExportMetricsServiceRequest` and an
`ExportMetricsServiceResponse`.

- **Stored.** Gauges, sums (cumulative or delta), and cumulative explicit-bucket histograms. See ADR 0010.
- **Refused.** Exponential histograms, summaries, and delta histograms. They are counted in
  `partialSuccess.rejectedDataPoints`, and `errorMessage` says why. The standard SDKs and the Collector send none
  of them by default.

## OTLP/HTTP: `POST /v1/traces`

The same bodies, statuses, and limits as `/v1/logs`, with an `ExportTraceServiceRequest` and an
`ExportTraceServiceResponse`. Spans have their own queue (`Veyra:Ingestion:MaxSpanQueueLength`, 50,000 spans), so a
burst of spans cannot hold back logs or metrics. See ADR 0014.

- **Stored.** Every span with a trace ID, a span ID, and a start time, as it arrives; nothing waits for the rest of
  its trace. Veyra does not sample: sample in the SDK or the Collector, as the
  [traces integration](../integrations/traces.md) shows.
- **Limits.** A span keeps at most 128 attributes, 128 events, and 32 links, attribute values up to 4 KB, and
  exception stack traces up to 32 KB. What is left out is counted on the span and shown in the trace view.
- **Refused.** Spans without a trace ID, a span ID, or a start time, counted in `partialSuccess.rejectedSpans`.

## OTLP/gRPC: `opentelemetry.proto.collector.logs.v1.LogsService/Export`

| Status | Meaning |
| --- | --- |
| `OK` | Records queued; `partial_success` lists refused records. |
| `UNAUTHENTICATED` | The key is missing, unknown, revoked, or expired. |
| `UNAVAILABLE` | Veyra is busy. The SDKs retry this automatically. |
| `INVALID_ARGUMENT` | The message could not be read. |
| `RESOURCE_EXHAUSTED` | Too many wrong keys from this address this minute. |

## OTLP/gRPC: `opentelemetry.proto.collector.metrics.v1.MetricsService/Export`

The same statuses as for logs; `partial_success` counts the refused data points.

## OTLP/gRPC: `opentelemetry.proto.collector.trace.v1.TraceService/Export`

The same statuses as for logs; `partial_success` counts the refused spans.

## Browsers: `POST /v1/logs`, `/v1/traces`, `/v1/metrics` with a browser key

Web apps send from the visitor's browser to the same address as servers (ADR 0087): a request with a browser app's
`vbk_` key takes the browser path below in full, whatever its path. `/browser/v1/logs`, `/browser/v1/traces`, and
`/browser/v1/metrics` answer the same, for apps set up before. See [browser apps](../integrations/browser-apps.md).

- **Key.** A browser app's send key from the Front ends page in Inventory, `Authorization: Bearer vbk_...`, over HTTP only, not
  gRPC. A server's `vyk_` key is refused on `/browser/v1/*`; the key is not accepted in the query string.
- **Origin.** The request's `Origin` must be one of the app's sites, or any port of `localhost`, `127.0.0.1`, or
  `[::1]` when the app allows local development: `403` otherwise. A preflight (`OPTIONS`) is
  answered `204` for any app's site, with `POST` (`GET` for `/browser/v1/config`), the headers `authorization` and `content-type`, and a day's
  `Access-Control-Max-Age`; `403` for any other.
- **Bodies.** The same formats as the server endpoints, at most 256 KB after decompression: `413` otherwise.
- **Limits.** Records a minute per visitor (client address) and per app, set per app. Over either: `429` with
  `Retry-After` until the minute ends, and nothing of the request is stored.
- **Stored as the app.** Veyra replaces `service.name` and `deployment.environment.name` with the app's and removes
  personal data before the pipeline: URLs lose their query, secrets and e-mail addresses are masked, user agents are
  shortened, and end users, client addresses, and resource attributes other than the app's own are dropped. Every
  resource is marked `telemetry.sdk.language` `webjs`.
- **Metrics.** Delta or cumulative; cumulative histograms and sums are turned into deltas per page load in memory.
- **Other statuses.** `401` for a missing or wrong key, `415` for another body type, `400` for a body that does not
  parse, and `503` with `Retry-After` when Veyra's queue is full, as on the server endpoints.

## Browsers: `GET /v1/config`, or `GET /browser/v1/config`

Which clicks the app's pages trace (ADR 0086), checked as the other browser endpoints are: the app's key, from one of
its sites. Cached for 15 seconds; pages read it once a minute.

```json
{
  "refreshSeconds": 60,
  "defaultRate": 0.1,
  "rates": { "Save order": 0.25 },
  "rules": [
    { "id": "…", "action": "Save order", "route": null, "codeHash": null, "slowerThanMs": 800, "failedOnly": false }
  ]
}
```

- **Rates** are shares from 0 to 1 per action; `defaultRate` is for an action not listed. Without a fixed share they
  aim at about 30 traces an hour per action and 60 a minute per app.
- **Rules** are the active catch rules. A rule of one browser has the SHA-256 hash of its code; the page compares the
  hash of the code it holds.
- **What a click sends.** Its root span carries `veyra.action`, and when kept `veyra.sample.reason` (`problem`,
  `rate`, or `catch`), `veyra.sample.rate` for `rate`, and `veyra.catch` with the rule's ID. These are the only
  `veyra.*` attributes a browser may send; Veyra removes the others.

## What happens next

Accepted records, points, and spans are queued in memory and written shortly after. The details, including when they
can be lost, are in [`docs/architecture/ingestion.md`](../architecture/ingestion.md).
