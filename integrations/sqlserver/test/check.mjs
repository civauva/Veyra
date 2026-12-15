// Checks what the Collector wrote while run.sh held a lock: every metric and event Veyra reads arrives, under the
// block attributes Veyra files it by (ADR 0018), with the values the seed set up.
//
// Usage: node check.mjs out/telemetry.jsonl

import { readdirSync, readFileSync } from "node:fs";

const file = process.argv[2];
const lines = readFileSync(file, "utf8").split("\n").filter(Boolean);

/** The latest value of each metric, keyed by name and its point attributes. */
const latest = new Map();

/** The highest value of each metric over the run, for states that come and go, such as a blocked session. */
const highest = new Map();

/** Every resource the metrics came with. */
const resources = [];

/** The event names of the log records. */
const events = new Set();

/** Log records whose attributes still carry a query plan. */
let plans = 0;

/** The plan XML the plans read sent (ADR 0020), one per plan. */
const planXml = [];

/** The rows of the live view's sessions query (ADR 0020), with their attributes and body. */
const sessions = [];

/** The answers of the connection probe (ADR 0028). */
const probes = [];

/** The rows of the backup history (ADR 0025), with their attributes and device. */
const backups = [];

/** The attributes of the server read's info point, which name the instance and its machine (ADR 0025). */
let info = {};
const kinds = new Map();

/** The rows of the indexes read (ADR 0020, area 9), with their attributes and key columns, which are the body. */
const indexes = [];

/** Every point of the statement metrics, with its attributes and whether it is a delta (VEY-43). */
const statements = [];

/** The text of each statement, by query hash, as the statement text read sends it apart (VEY-96). */
const texts = new Map();

/** The key of every deadlock record, which the bookmarked events read sends once (VEY-96). */
const deadlocks = [];

const text = (value) => Object.values(value ?? {})[0];
const attributes = (list) => Object.fromEntries((list ?? []).map((one) => [one.key, text(one.value)]));

for (const line of lines) {
  const batch = JSON.parse(line);

  for (const resourceMetrics of batch.resourceMetrics ?? []) {
    resources.push(attributes(resourceMetrics.resource.attributes));

    for (const scope of resourceMetrics.scopeMetrics) {
      for (const metric of scope.metrics) {
        const points = (metric.gauge ?? metric.sum ?? { dataPoints: [] }).dataPoints;

        for (const point of points) {
          const parts = Object.values(attributes(point.attributes)).join(",");
          const reading = Number(point.asDouble ?? point.asInt);
          latest.set(`${metric.name}|${parts}`, reading);

          if (metric.name === "sqlserver.server.info") {
            info = attributes(point.attributes);
          }

          highest.set(`${metric.name}|${parts}`, Math.max(highest.get(`${metric.name}|${parts}`) ?? -Infinity, reading));

          if (metric.name.startsWith("sqlserver.statement.")) {
            statements.push({
              name: metric.name,
              delta: metric.sum?.aggregationTemporality === 1,
              value: Number(point.asDouble ?? point.asInt),
              ...attributes(point.attributes),
            });
          }
        }
      }
    }
  }

  for (const resourceLogs of batch.resourceLogs ?? []) {
    for (const scope of resourceLogs.scopeLogs ?? []) {
      for (const record of scope.logRecords ?? []) {
        events.add(record.eventName);

        const row = attributes(record.attributes);

        if (row.veyra_record !== undefined) {
          kinds.set(row.veyra_record, (kinds.get(row.veyra_record) ?? 0) + 1);
        }

        if (row.veyra_record === "sqlserver.session") {
          sessions.push({ ...row, text: text(record.body) ?? "" });
        }

        if (row.veyra_record === "sqlserver.probe") {
          probes.push(row);
        }

        if (row.veyra_record === "sqlserver.statement") {
          texts.set(row.key, text(record.body) ?? "");
        }

        if (row.veyra_record === "sqlserver.index") {
          indexes.push({ ...row, key_columns: text(record.body) ?? "" });
        }

        if (row.veyra_record === "sqlserver.deadlock") {
          deadlocks.push(row.key);
        }

        if (row.veyra_record === "sqlserver.plan") {
          planXml.push(text(record.body) ?? "");
        }

        if (row.veyra_record === "sqlserver.backup") {
          backups.push({ ...row, device: text(record.body) ?? "" });
        }

        if (attributes(record.attributes)["sqlserver.query_plan"] !== undefined) {
          plans += 1;
        }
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
const value = (name, parts = "") => latest.get(`${name}|${parts}`);
const names = new Set([...latest.keys()].map((key) => key.split("|")[0]));

// Every metric the database screen and the rules read.
for (const name of [
  "sqlserver.batch.request.rate",
  "sqlserver.user.connection.count",
  "sqlserver.processes.blocked",
  "sqlserver.deadlock.rate",
  "sqlserver.page.life_expectancy",
  "sqlserver.os.wait.duration",
  "sqlserver.database.latency",
  "sqlserver.database.operations",
  "sqlserver.database.size",
  "sqlserver.database.backup.age",
  "sqlserver.agent.job.failed",
  "sqlserver.agent.job.last_run",
  "sqlserver.agent.job.duration",
  "sqlserver.query.duration.max",
  "sqlserver.statement.elapsed",
  "sqlserver.statement.cpu",
  "sqlserver.statement.executions",
  "sqlserver.statement.logical_reads",
  "sqlserver.error_watch.running",
]) {
  expect(names.has(name), `${name} never arrived`);
}

// Every resource names the server the way Veyra files it, and its environment.
expect(resources.length > 0, "no metrics arrived");
for (const resource of resources) {
  expect(resource["db.system.name"] === "microsoft.sql_server", "a resource without db.system.name");
  expect(resource["server.address"] === "sql-check-01", "a resource without server.address");
  expect(resource["deployment.environment.name"] === "production", "a resource without an environment");
}

// What the seed set up.
expect(value("sqlserver.agent.job.failed", "Nightly full backup - reporting") === 1, "the failing job is not failed");
expect(value("sqlserver.agent.job.failed", "Purge sessions") === 0, "the succeeding job is not succeeded");
expect(value("sqlserver.database.backup.age", "shop") >= 0, "shop has no backup age");
expect(value("sqlserver.database.backup.age", "reporting") === undefined, "reporting was never backed up");
expect(value("sqlserver.database.size", "shop,data") > 0, "shop has no data size");
// run.sh fires a deadlock while the Collector reads; its graph must arrive (ADR 0020, area 3).
const received = [...kinds].map(([kind, count]) => `${kind} ${count}`).join(", ");
expect(kinds.has("sqlserver.deadlock"), `no deadlock record arrived; records: ${received}`);
// The events read reads on from its bookmark, so a deadlock arrives once, and every read ends with the bookmark.
expect(new Set(deadlocks).size === deadlocks.length, `a deadlock arrived ${deadlocks.length} times`);
expect(kinds.has("sqlserver.bookmark"), `the events read sent no bookmark; records: ${received}`);
// The indexes read is one batch over every database; shop's indexes must arrive (VEY-96).
expect(kinds.has("sqlserver.index"), `no index record arrived; records: ${received}`);
// reporting has a collation other than the server's, so its names arrive beside shop's only if the read gives them one
// collation (VEY-102).
const totals = indexes.find((row) => row.row_type === "usage" && row.index_name === "IX_Totals_Region");
expect(indexes.some((row) => row.row_type === "usage" && row.database_name === "shop"), "no index of shop arrived");
expect(totals !== undefined && totals.database_name === "reporting" && totals.table_name === "dbo.Totals"
  && totals.key_columns === "Region", `reporting's index did not arrive whole: ${JSON.stringify(totals)}`);
// reporting also has a table-valued function with a key, which the usage functions refuse: the read leaves it out, and
// reporting's index after it still arrives (VEY-108).
expect(!indexes.some((row) => row.table_name === "dbo.SplitList"), "the function's table arrived as an index");

// The machine and the backup history (ADR 0025): the seed took a full, a differential, and a log backup of shop.
expect((value("sqlserver.os.memory.total") ?? 0) > 0, "the machine's memory never arrived");
expect((info.os_name ?? "").length > 0, `the operating system never arrived: ${JSON.stringify(info)}`);
for (const type of ["full", "differential", "log"]) {
  const backup = backups.find((row) => row.database_name === "shop" && row.backup_type === type);
  expect(backup !== undefined, `no ${type} backup of shop arrived; records: ${received}`);
  expect(
    backup === undefined
      || (Number(backup.started) > 0 && Number(backup.started) <= Number(backup.sample) && Number(backup.bytes) > 0
        && backup.copy_only === "0" && backup.device.startsWith("/var/opt/mssql/data/shop") && backup.key !== ""),
    `the ${type} backup of shop is not whole: ${JSON.stringify(backup)}`,
  );
}

// The check's login has every grant of the SQL Server guide, so the agent reports none missing (VEY-58).
const permissions = [...latest].filter(([key]) => key.startsWith("sqlserver.login.permission.missing|"));
expect(permissions.length === 15, `the agent reported ${permissions.length} permissions, not 15`);
for (const [key, missing] of permissions) {
  expect(missing === 0, `${key.split("|")[1]} is missing`);
}
// master and model are dated 2003 on every server; a database never checked counts from the installation instead.
for (const [key, age] of latest) {
  if (key.startsWith("sqlserver.database.checkdb.age|") || key.startsWith("sqlserver.database.log_backup.age|")) {
    expect(age < 10 * 365 * 86400, `${key} counts from before the installation: ${age} s`);
  }
}
expect((highest.get("sqlserver.query.duration.max|shop") ?? 0) >= 20, "the blocked update is not the longest query");
expect(Math.max(...[...highest].filter(([key]) => key.startsWith("sqlserver.processes.blocked|")).map(([, v]) => v)) >= 1,
  "no session counted as blocked");

// The receiver's own query events are off: the sessions query replaces its samples, the statements its top queries.
expect(!events.has("db.server.query_sample"), "the receiver's query samples are still on");
expect(!events.has("db.server.top_query"), "the receiver's top queries are still on");

// The live view: a read every 10 seconds, each with its server row; the sleeping connection that holds a transaction
// open heads a chain, and the update waits for it; the agent's own sessions are left out.
const reads = new Map();
for (const row of sessions) {
  reads.set(row.sample, [...(reads.get(row.sample) ?? []), row]);
}
// The live view is read every 30 seconds (VEY-96): three reads in the 90 seconds, one of them perhaps cut short.
expect(reads.size >= 2, `only ${reads.size} reads of the live view arrived`);
expect([...reads.values()].every((rows) => rows.some((row) => row.session_id === "0")), "a read without its server row");
expect(sessions.some((row) => row.session_id === "0" && Number(row.tempdb_size_kb) > 0), "tempdb's size never arrived");
const sleeper = sessions.find(
  (row) => row.running === "0" && row.blocking === "1" && Number(row.transaction_ms) > 0 && row.text.includes("Id = 2"),
);
expect(sleeper !== undefined, "the sleeping connection with an open transaction never headed a chain");
expect(
  sleeper === undefined || sessions.some((row) => row.blocked_by === sleeper.session_id && row.wait_type.startsWith("LCK_M_")),
  "no update waited for the sleeping connection",
);
expect(!sessions.some((row) => row.program === "veyra-collector" && row.blocking === "0" && row.blocked_by === "0"),
  "the agent's own sessions were sent");
expect(plans === 0, `${plans} log records still carry a query plan`);

// The plans leave without the values they were compiled with (VEY-126): run.sh compiled one with an e-mail address.
// The parameter keeps its name and type, and the plan stays whole, so it still opens in SSMS.
const emailPlan = planXml.find((xml) => xml.includes('Column="@email"'));
expect(planXml.length > 0, `no plan arrived; records: ${received}`);
expect(!planXml.some((xml) => xml.includes("max.mustermann")), "a plan still carries the value it was compiled with");
expect(
  emailPlan !== undefined && emailPlan.includes('ParameterCompiledValue="(removed)"') && emailPlan.includes("nvarchar(256)"),
  `the plan with @email lost its parameter or kept its value: ${(emailPlan ?? "none").slice(0, 300)}`,
);
expect(planXml.every((xml) => xml.trimEnd().endsWith("</ShowPlanXML>")), "a plan arrived cut or broken");

// The statements, as what each minute added: the query run once arrives counted in full, in its database, as the
// application's; the agent's own statements are marked as its own and carry their read's name. An application's
// statement carries no text: it comes once as a record of its own (VEY-96).
expect(statements.length > 0 && statements.every((point) => point.delta), "statement metrics are not deltas");
expect(
  statements.every((point) => point.agent === "true" || (point.query_text ?? "") === ""),
  "an application's statement metric carries its text",
);
expect(
  statements.some((point) => /^\/\* veyra-agent: [^*]+\*\/$/.test(point.query_text ?? "")),
  "no statement of the agent carries its read's name",
);
const oneOffHash = [...texts].find(([, body]) => body.includes("TOP (2000) object_id"))?.[0];
expect(oneOffHash !== undefined, `the query run once sent no text; texts: ${texts.size}`);
const oneOff = statements.filter(
  (point) => point.name === "sqlserver.statement.executions" && point.query_hash === oneOffHash,
);
expect(oneOff.reduce((sum, point) => sum + point.value, 0) >= 1, "the query run once was not counted");
expect(oneOff.every((point) => point.database_name === "shop" && point.agent === "false"), "the query run once is not shop's");
expect(statements.some((point) => point.agent === "true"), "no statement is marked as the agent's own");

// The connection probe (ADR 0028): one row with the probe's ID, the server's version and edition, its databases as
// JSON, and no permission missing, since the check's login has every grant.
const probe = probes[0];
expect(probe !== undefined, `the probe never answered; records: ${received}`);
if (probe !== undefined) {
  const parse = (json) => {
    try {
      return JSON.parse(json);
    } catch {
      return null;
    }
  };
  const databases = parse(probe.database_names);
  expect(probe.probe === "0195a00000007000800000000000c0de", `the probe answered under ${probe.probe}`);
  expect(/^1[5-7]\./.test(probe.version ?? ""), `the probe read version ${probe.version}`);
  expect((probe.edition ?? "").length > 0 && (probe.update_level ?? "").length > 0, "the probe read no edition");
  expect(probe.platform === "sqlserver", `the probe read platform ${probe.platform}`);
  expect(Number(probe.databases) >= 6, `the probe counted ${probe.databases} databases`);
  expect(Array.isArray(databases) && databases.some((one) => one.name === "shop"), `the probe's databases: ${probe.database_names}`);
  expect(JSON.stringify(parse(probe.missing)) === "[]", `the probe says the login lacks ${probe.missing}`);
}

// The template states its version, and the previous version ships beside it, named after its version (ADR 0028).
const template = readFileSync(new URL("../collector.yaml", import.meta.url), "utf8");
const older = readdirSync(new URL("..", import.meta.url))
  .filter((name) => /^collector\.\d+\.\d+\.\d+\.yaml$/.test(name));
expect(older.length === 1, `one previous version should ship beside collector.yaml: ${older.join(", ")}`);
expect(/^# veyra-template: sqlserver \d+\.\d+\.\d+$/m.test(template), "collector.yaml states no version");
for (const name of older) {
  const previous = readFileSync(new URL(`../${name}`, import.meta.url), "utf8");
  const version = name.slice("collector.".length, -".yaml".length);
  expect(previous.includes(`# veyra-template: sqlserver ${version}\n`), `${name} is not version ${version}`);
  expect(!template.includes(`# veyra-template: sqlserver ${version}\n`), `collector.yaml is still ${version}`);
}
expect(/^# veyra-collector: .+$/m.test(template) && /^# veyra-sql-server: .+$/m.test(template),
  "collector.yaml states no Collector or SQL Server");

if (failures.length > 0) {
  console.error(`SQL Server check failed:\n- ${failures.join("\n- ")}`);
  process.exit(1);
}

console.log(
  `SQL Server check passed: ${names.size} metrics, ${reads.size} live reads, ${lines.length} batches.`,
);
