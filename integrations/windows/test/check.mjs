// Checks what the Collector wrote with integrations/windows: the host's metrics under host.name, Event Log errors and
// nothing milder, and IIS requests as logs of their site's service with Veyra's attribute names (VEY-35, ADR 0018),
// and the Service Control Manager's changes of services as Veyra's uptime checks read them (ADR 0049).
//
//   node check.mjs out/telemetry.jsonl [--iis] [--own-event] [--restarted-spooler]
import { readFileSync } from "node:fs";

const [path, ...flags] = process.argv.slice(2);
const iis = flags.includes("--iis");
const ownEvent = flags.includes("--own-event");
const restartedSpooler = flags.includes("--restarted-spooler");
const batches = readFileSync(path, "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line));

const attributes = (list) =>
  Object.fromEntries(
    (list ?? []).map(({ key, value }) => [key, value.stringValue ?? value.intValue ?? value.doubleValue ?? value.boolValue]),
  );

const metrics = new Set();
const hostResources = [];
const programs = [];
const events = [];
const requests = [];
const services = [];

for (const batch of batches) {
  for (const resourceMetrics of batch.resourceMetrics ?? []) {
    const resource = attributes(resourceMetrics.resource?.attributes);
    hostResources.push(resource);

    for (const scope of resourceMetrics.scopeMetrics ?? []) {
      for (const metric of scope.metrics ?? []) {
        metrics.add(metric.name);

        if (metric.name.startsWith("program.")) {
          const points = (metric.sum ?? metric.gauge)?.dataPoints ?? [];
          programs.push({ resource, name: metric.name, points });
        }
      }
    }
  }

  for (const resourceLogs of batch.resourceLogs ?? []) {
    const resource = attributes(resourceLogs.resource?.attributes);

    for (const scope of resourceLogs.scopeLogs ?? []) {
      for (const record of scope.logRecords ?? []) {
        const row = { resource, severity: record.severityNumber ?? 0, attributes: attributes(record.attributes), record };

        (row.attributes.veyra_record === "windows.service"
          ? services
          : resource["service.name"]
            ? requests
            : events
        ).push(row);
      }
    }
  }
}

const failures = [];
const expect = (ok, message) => {
  if (!ok) {
    failures.push(message);
  }
};

for (const name of [
  "system.cpu.time",
  "system.memory.usage",
  "system.filesystem.usage",
  "system.disk.io",
  "system.network.io",
  "system.paging.usage",
]) {
  expect(metrics.has(name), `${name} never arrived`);
}

expect(hostResources.length > 0, "no metrics arrived");

// Programs (VEY-107, ADR 0040): one point a read per program and metric, under its executable name and no process ID,
// with a count of its processes.
expect(programs.length > 0, "no program's memory or CPU arrived");
expect(![...metrics].some((name) => name.startsWith("process.")), "a process.* metric arrived beside the programs");
expect(
  programs.every(
    (program) =>
      program.resource["process.executable.name"] &&
      program.resource["process.pid"] === undefined &&
      program.resource["process.command_line"] === undefined &&
      program.resource["veyra.program.small"] === undefined,
  ),
  "a program without its name, or with a process ID, command line, or the small marker",
);
expect(
  ["program.memory.usage", "program.cpu.time", "program.count"].every((name) => metrics.has(name)),
  "program.memory.usage, program.cpu.time, or program.count never arrived",
);
expect(
  programs.every((program) => new Set(program.points.map((point) => point.timeUnixNano)).size === program.points.length),
  "a program with two points of one read: its processes were not added up",
);
expect(
  programs
    .filter((program) => program.name === "program.count")
    .every((program) => program.points.every((point) => Number(point.asInt) >= 1 && Number(point.asInt) < 10_000)),
  "a program's process count is not a count",
);
expect(
  programs
    .filter((program) => program.name === "program.memory.usage")
    .every((program) => program.points.every((point) => Number(point.asInt) >= 30 * 1024 * 1024)),
  "a program under 30 MiB arrived",
);
expect(
  hostResources.every((resource) => resource["host.name"] && resource["deployment.environment.name"] === "production"),
  "a metric without host.name or the environment",
);

// The Event Log: errors and worse only, each under the host.
expect(events.length > 0, "no Event Log error arrived");
expect(
  events.every((event) => event.severity >= 17),
  `an Event Log record milder than an error arrived: severity ${Math.min(...events.map((event) => event.severity))}`,
);
expect(
  events.every((event) => event.resource["host.name"]),
  "an Event Log record without host.name",
);
expect(
  events.every((event) => typeof event.record.body?.stringValue === "string" && event.attributes["windows.event.id"]),
  "an Event Log record whose text is not its message, or without its event ID",
);

if (ownEvent) {
  expect(
    events.some((event) => JSON.stringify(event.record.body ?? "").includes("Veyra's Windows check wrote this error.")),
    "the check's own Application error did not arrive",
  );
}

// IIS: every request a log of its site's service, 5xx an error, with the method, path, status, and time taken.
expect(requests.length > 0, "no IIS request arrived");
expect(
  requests.every((request) => /^W3SVC\d+$/.test(request.resource["service.name"]) && request.resource["host.name"]),
  "an IIS request without its site's service or host",
);
expect(
  requests.every(
    (request) =>
      request.attributes["http.request.method"] &&
      request.attributes["url.path"] &&
      request.attributes["http.response.status_code"] &&
      request.attributes["iis.time_taken_ms"] !== undefined &&
      request.attributes.date === undefined,
  ),
  "an IIS request without Veyra's attribute names, or with the raw W3C fields",
);
expect(
  requests.every((request) => request.record.timeUnixNano && request.record.timeUnixNano !== "0"),
  "an IIS request without its time",
);
expect(
  requests.some(
    (request) =>
      request.attributes["http.response.body.size"] !== undefined &&
      request.attributes["http.request.body.size"] !== undefined,
  ),
  "no IIS request with the bytes it sent and received",
);
expect(
  requests.every((request) =>
    ["http.response.body.size", "http.request.body.size", "sent", "received"].every((name) =>
      /^\d+$/.test(request.attributes[name] ?? "0"),
    ),
  ),
  "an IIS request with empty byte counts, as from a site that does not log them",
);

// The test site with years of logs (VEY-142): only its two newest files are read, across a midnight while running.
const rollover = requests
  .filter((request) => request.resource["service.name"] === "W3SVC90")
  .map((request) => request.attributes["url.path"]);

for (const path of ["/rollover/today", "/rollover/yesterday", "/rollover/tomorrow", "/rollover/today-late"]) {
  expect(
    rollover.filter((one) => one === path).length === 1,
    `${path} arrived ${rollover.filter((one) => one === path).length} times, not once`,
  );
}

for (const path of ["/rollover/old", "/rollover/old-late"]) {
  expect(!rollover.includes(path), `${path} arrived from a log older than the site's two newest`);
}

if (iis) {
  expect([...metrics].some((name) => name.startsWith("iis.")), "IIS's own metrics never arrived");
  expect(
    requests.some((request) => request.attributes["http.response.status_code"] === "404" && request.severity === 13),
    "the 404 did not arrive as a warning",
  );
} else {
  const byStatus = Object.fromEntries(
    requests.map((request) => [request.attributes["http.response.status_code"], request.severity]),
  );

  expect(byStatus["200"] === 9, `the 200 is not info: ${byStatus["200"]}`);
  expect(byStatus["404"] === 13, `the 404 is not a warning: ${byStatus["404"]}`);
  expect(byStatus["500"] === 17, `the 500 is not an error: ${byStatus["500"]}`);
  expect(
    requests.some((request) => request.resource["service.name"] === "W3SVC2"),
    "the site that logs no byte counts sent nothing",
  );
}

// Watched services (ADR 0049): every Service Control Manager change, read from the log's start, with the parts Veyra
// reads. Event 7036's binary part is the service's key name and its state's number in UTF-16, such as Spooler/4.
const decode = (hex) => Buffer.from(hex ?? "", "hex").toString("utf16le").replace(/\0+$/, "");
const changes = services.filter((service) => String(service.attributes["windows.event.id"]) === "7036");

expect(changes.length > 0, "no service change (event 7036) arrived");
expect(
  services.every((service) => service.resource["host.name"] && service.resource["deployment.environment.name"]),
  "a service change without its host or environment",
);
expect(
  changes.every((change) => change.attributes["windows.service.param1"]),
  "a service change without the service's display name",
);
expect(
  changes.some((change) => /^[^/]+\/\d$/.test(decode(change.attributes["windows.service.binary"]))),
  `no service change whose binary part reads name/state: ${decode(changes[0]?.attributes["windows.service.binary"])}`,
);

if (restartedSpooler) {
  const spooler = changes.map((change) => decode(change.attributes["windows.service.binary"]));

  expect(spooler.includes("Spooler/1"), "the Print Spooler's stop did not arrive");
  expect(spooler.includes("Spooler/4"), "the Print Spooler's start did not arrive");
}

if (failures.length > 0) {
  console.error("Windows check failed:");

  for (const failure of failures) {
    console.error(`- ${failure}`);
  }

  process.exit(1);
}

console.log(
  `Windows check passed: ${metrics.size} metrics, ${events.length} Event Log errors, ${requests.length} IIS requests, ` +
    `${services.length} service changes.`,
);
