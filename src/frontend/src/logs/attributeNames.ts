/*
 * Plain names for the keys a log record's attributes carry (VEY-94). The keys are what the code that wrote the record
 * called its fields, such as `code.function.name` or `cur_mem_mib`, which mean little to the person reading the log.
 * Well-known keys, from the OpenTelemetry conventions and the Collector, have names of their own; any other key is
 * spelled out word by word. The key itself stays where it is needed: in the Advanced view, on hover, in the JSON, and
 * in queries.
 */

/** Names for the keys the OpenTelemetry conventions and the Collector use. */
const knownNames: Record<string, string> = {
  // Where in the code the record was written.
  "code.function.name": "Function",
  "code.function": "Function",
  "code.namespace": "Namespace",
  "code.file.path": "Source file",
  "code.filepath": "Source file",
  "code.line.number": "Line",
  "code.lineno": "Line",
  "code.column.number": "Column",
  "code.stacktrace": "Stack trace",
  "exception.type": "Exception",
  "exception.message": "Exception message",
  "exception.stacktrace": "Stack trace",
  error: "Error",
  "error.type": "Error type",
  "thread.id": "Thread",
  "thread.name": "Thread name",
  "otel.scope.name": "Reported by",
  "otel.scope.version": "Reporter version",
  "log.file.path": "Log file",
  "log.file.name": "Log file name",
  "log.iostream": "Output stream",

  // Requests and the network.
  "http.request.method": "HTTP method",
  "http.method": "HTTP method",
  "http.response.status_code": "HTTP status",
  "http.status_code": "HTTP status",
  "http.route": "Route",
  "url.full": "URL",
  "url.path": "Path",
  "url.query": "Query string",
  "server.address": "Server",
  "server.port": "Server port",
  "client.address": "Client",
  "network.peer.address": "Peer",
  "user_agent.original": "Browser or client",
  "enduser.id": "User",
  "user.id": "User",
  "session.id": "Session",

  // Databases and messaging.
  "db.system.name": "Database engine",
  "db.system": "Database engine",
  "db.namespace": "Database",
  "db.name": "Database",
  "db.query.text": "Query",
  "db.statement": "Query",
  "db.operation.name": "Operation",
  "messaging.system": "Messaging system",
  "messaging.destination.name": "Queue or topic",

  // What sent the record.
  "service.name": "Service",
  "service.version": "Version",
  "service.namespace": "Service group",
  "service.instance.id": "Instance",
  "deployment.environment.name": "Environment",
  "deployment.environment": "Environment",
  "host.name": "Host",
  "host.arch": "Architecture",
  "os.type": "Operating system",
  "os.description": "Operating system",
  "process.pid": "Process ID",
  "process.executable.name": "Program",
  "process.command_line": "Command line",
  "process.runtime.name": "Runtime",
  "process.runtime.version": "Runtime version",
  "container.name": "Container",
  "container.id": "Container ID",
  "container.image.name": "Image",
  "k8s.namespace.name": "Kubernetes namespace",
  "k8s.pod.name": "Pod",
  "cloud.provider": "Cloud",
  "cloud.region": "Region",
  "telemetry.sdk.name": "Telemetry SDK",
  "telemetry.sdk.language": "SDK language",
  "telemetry.sdk.version": "SDK version",

  // The Veyra agent, the OpenTelemetry Collector, about itself.
  "otelcol.component.kind": "Agent part",
  "otelcol.component.id": "Agent component",
  "otelcol.pipeline.id": "Agent pipeline",
  "otelcol.signal": "Signal",
  cur_mem_mib: "Memory in use (MiB)",
  dropped_items: "Items dropped",
  rejected_items: "Items rejected",
  interval: "Retry in",
};

/** Short words written out, and the ones written in capitals. */
const words: Record<string, string> = {
  cur: "current",
  mem: "memory",
  num: "number",
  cnt: "count",
  msg: "message",
  err: "error",
  req: "request",
  res: "response",
  resp: "response",
  addr: "address",
  dur: "duration",
  id: "ID",
  ids: "IDs",
  url: "URL",
  uri: "URI",
  http: "HTTP",
  sql: "SQL",
  ip: "IP",
  os: "OS",
  cpu: "CPU",
  pid: "PID",
  api: "API",
};

/** Units that end a key, shown in brackets after the name. */
const units: Record<string, string> = {
  ms: "ms",
  us: "µs",
  ns: "ns",
  sec: "s",
  secs: "s",
  seconds: "s",
  mib: "MiB",
  mb: "MB",
  kib: "KiB",
  kb: "KB",
  gib: "GiB",
  gb: "GB",
  bytes: "bytes",
  pct: "%",
  percent: "%",
};

/** Last steps that say little alone, so the step before them is kept: `order.id` is "Order ID", not "ID". */
const generic = new Set(["id", "name", "type", "kind", "version", "count", "size", "status", "code", "number"]);

/**
 * A plain name for an attribute's key: its own name when it is a well-known key, or the key spelled out word by word.
 *
 * @param key - The key as the record carries it, such as `code.function.name` or `queue_wait_ms`.
 * @returns The name to show, such as "Function" or "Queue wait (ms)"; the key itself when there is nothing to spell.
 */
export function attributeLabel(key: string): string {
  const known = knownNames[key];

  if (known) {
    return known;
  }

  const steps = key.split(".").filter(Boolean);
  const last = steps.at(-1) ?? "";
  const kept = steps.length > 1 && generic.has(last.toLowerCase()) ? steps.slice(-2) : [last];
  const parts = kept.flatMap(splitWords).map((part) => part.toLowerCase());

  if (parts.length === 0) {
    return key;
  }

  const unit = parts.length > 1 ? units[parts.at(-1) ?? ""] : undefined;
  const named = (unit ? parts.slice(0, -1) : parts).map((part) => words[part] ?? part);
  const text = named.join(" ");
  const sentence = text.charAt(0).toUpperCase() + text.slice(1);

  return unit ? `${sentence} (${unit})` : sentence;
}

/**
 * The words of one step of a key, split at underscores, dashes, and the humps of camelCase.
 *
 * @param step - One dot-separated step, such as `cart_total` or `orderId`.
 * @returns Its words, without empty ones.
 */
function splitWords(step: string): string[] {
  return step
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .split(/[\s_-]+/)
    .filter(Boolean);
}
