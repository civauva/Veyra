# 0060. Log queries to replace Seq: one query tree, alerts on it, counts by property, event types, and rules

Date: 2026-12-06
Status: Accepted; supersedes the refusal of `OR` and `NOT` in [0024](0024-log-queries-saved-views-export.md) and adds to
the budgets of [0015](0015-query-speed-budgets-and-counts.md)

## Context

The owner wants a team to be able to switch off Seq and use Veyra for its logs (VEY-193). Veyra already has the
basics:

- OTLP logs, with search by words, phrases, `field:value`, and `level>=`.
- Live, saved views, and export of up to 100,000 lines.
- Issues, and a log's trace.

Five things are missing:

- **A full query language.** `OR`, `NOT`, brackets, comparisons, wildcards, and `in [...]`. ADR 0024 refuses `OR`
  and `NOT` on purpose, so that a query written for them never changes meaning later.
- **Alerts on a team's own log queries.** Only the built-in rules exist today (ADR 0012).
- **Counts and charts by any property.** For example, lines by `ExceptionType`, or the p95 of `Elapsed`.
- **Message templates.** Seq groups lines by their template ("event types"). Veyra drops the template.
- **Rules for keeping and dropping lines.** Some lines need to be kept longer than others, and noisy lines need to be
  dropped as they arrive.

The owner's condition is that all of it must be very fast. These are today's facts that speed depends on:

- **The query.**
  - The parser in the Query module turns the text into one flat `LogQuery` in Core: lists of values, all ANDed.
  - Storage turns `LogQuery` into SQL, and Live's `LiveLogFilter` repeats the same test in memory.
  - Nothing else can use the parser, because modules reference only Core.
- **The indexes** of `storage.log_record`, which has daily partitions:
  - time;
  - service and time;
  - trace;
  - host;
  - words by hour (ADR 0016);
  - attributes with `jsonb_path_ops`, which serves equality (`@>`) and existence (`@?`) only.
- **Attribute values are strings** in a `jsonb` column.
- **Stepping over a record** without an index to narrow it costs about 1.8 µs: reading it, then testing it (ADR 0016).
  So 150,000 records cost about 270 ms.
- **The counts.** Records per minute and hour, by environment, service, and severity, are written in the same
  transaction as each batch's `COPY` (ADR 0015). They answer counts over any range in milliseconds.
- **The log writer** in Ingestion takes batches of up to 5,000 records from a bounded queue. It writes them through
  `ILogWriter`, then hands them to Live.
- **Built-in alert rules** are evaluated every 30 seconds. They read counts, never records.
- **Retention** drops whole day partitions, then more of the oldest days while storage is over its cap.

## Decision

### 1. One query tree, parsed in Core

The parser moves from the Query module to Core. It is pure code with no I/O. Ingestion (drop rules), Alerting (alert
rules), and Storage (retention rules) then parse the same text into the same tree, as search and Live do.

**Grammar.** Keywords are upper case only, as ADR 0024 promised, so `or` and `not` stay searchable words.

```
query     = or-expr [ "|" stage ]
or-expr   = and-expr { "OR" and-expr }
and-expr  = unary { [ "AND" ] unary }          a space is AND
unary     = ( "NOT" | "-" ) unary | primary
primary   = "(" or-expr ")" | term
term      = word | "phrase" | field op value | field "in" "[" value { "," value } "]" | "has:" field
op        = ":" | "=" | "!=" | ">" | ">=" | "<" | "<="
value     = text | "quoted text" | number | ISO time, where text may hold * as a wildcard
stage     = "count by" field { "," field } [ "," measure ] | measure
measure   = ( "count" | "avg" | "min" | "max" | "p50" | "p90" | "p95" | "p99" ) "of" field
```

- **Precedence.** `NOT` binds tightest, then `AND`, then `OR`. Brackets override them.
- **Fields.** The fields of ADR 0024, plus:
  - `type:`, an event type (section 6);
  - `has:`, a property that is present;
  - any other name, a record attribute.
  `level` compares by severity, so `level>=warn` keeps its meaning.
- **Limits.** 2,000 characters, 64 terms, and brackets 8 deep. Beyond them the answer is a `400` with the position.
- **Errors** name the position and what was expected, as in ADR 0024.
- **What a query holds.** `GET /api/v1/logs/parse` answers the tree with each term's start and end, and the stage. The
  browser still never interprets the text. Only the server parses.
- **Storage.** Saved views, alert rules, and keep and drop rules store the text and the grammar's version. On start,
  Veyra parses them all again. A rule that no longer parses is switched off and listed on Settings, with the error.
  Nothing is dropped silently.

`LogQuery` gains a `Condition` (the tree). Its flat filters stay, as the parameters of the Forecast look and of other
screens, ANDed with the tree.

### 2. Two compilers, one meaning

- **SQL.** Storage compiles the tree to SQL (section 3).
- **Memory.** Core compiles the tree to a predicate over `LogRecord`. Live, alert matching (section 5), and drop
  rules (section 7) use it.
  - The predicate allocates nothing while it tests a line.
  - A line's words are split once, and only when a term needs them.
- **Agreement.** A test generates records and queries and requires the two compilers to agree on every pair, so a
  query means the same thing in a search, in Live, and in an alert.

### 3. The planner: indexed or refused, never slow

Each term is one of two kinds:

| Kind | Terms |
| --- | --- |
| **Indexed**: found through an index or the counts | `service`, `env`, `host`, `level`, `level>=`, `trace`, `span`, words, `type:`, attribute equality (`@>`), `has:` (`@?`), `in [...]` of these, and every operator on an indexed property (section 4) |
| **Checked**: tested on each record the indexed terms found | `NOT`; `!=`; wildcards on the message or on a property that is not indexed; comparisons on a property that is not indexed; phrases, which are checked after their words, as today |

- **`OR`** is indexed when every branch has an indexed term. It becomes a `BitmapOr` within each day partition, and
  hour by hour for words.
- **Before any SQL is run,** the planner bounds how many records the checked terms will step over:
  - It is exact from the counts when the indexed part uses only what the counts keep: environment, service, level,
    host, event type, and indexed properties.
  - Otherwise it is PostgreSQL's estimate for the indexed part, read with `EXPLAIN` without running the query, in a
    few milliseconds.
- **`Query.MaxCheckedRecords`** (150,000 by default, about 270 ms) is a setting on the Settings screen.
  - A query over it is refused with `422` and a hint, computed from the counts. For example: "Narrow the range to the
    last 6 hours", "Add a service", or "Index the property `Elapsed`".
  - A query never runs slowly without saying so.
- **`NOT` on a field the counts keep** is counted from the counts, and listed by stepping over the records it
  excludes, which the counts give exactly.
- **Paging stays keyset** on `(timestamp, id)`.
- **A safety net.** Each search sets `statement_timeout` to 2 seconds, so a wrong estimate cannot hold a connection.
  A timeout is logged as a broken budget.

### 4. Indexed properties

An Admin chooses up to 10 attributes on Settings → Logs, each as text or as a number.

- **Indexes.** Each day partition gets a btree index on the value and the time:
  - text: `((attributes ->> 'X') text_pattern_ops, timestamp)`;
  - number: `(storage.as_number(attributes ->> 'X'), timestamp)`. `as_number` is an immutable SQL function that
    answers `NULL` for text that is not a number, so a stray value never fails a write.
- **What they serve.** Equality, `in`, prefixes (`X:pay*`), comparisons, and grouping, over any range, through the
  index.
- **When the indexes are built.** New days get them when their partition is created. Existing days get them from a
  background job with `CREATE INDEX CONCURRENTLY`, newest day first, as in ADR 0016. Until a day has an index, the
  property's terms are checked terms on that day.
- **What they cost.** Each indexed property costs a write. The benchmark measures it (section 10), and Settings → Logs
  shows the measured cost next to each property.

### 5. Alerts on log queries

An Editor saves a query as a rule. Alerting keeps it in `alerting.log_rule`:

- a name;
- the query text and grammar version, without a stage;
- a window of 1 to 60 minutes;
- a condition: count `>` N or count `<` N;
- a severity;
- what it is on: a service or a host, so that the alert has a subject (ADR 0012) and shows on that thing's page and
  the map;
- channels;
- what the alert means and how to fix it, both required;
- whether it is on.

At most 200 rules (a setting). Changes are recorded in the audit trail (ADR 0041).

**Lines are matched as they are written, not queried.**

1. Alerting compiles its rules into one rule set. It hands the set to Ingestion through `ILogRuleMatchers` in Core and
   swaps it whole when a rule changes.
2. Before a batch is written, the log writer runs the rule set over it. The result is a count per rule version and
   minute.
3. `ILogWriter.WriteAsync` takes these counts with the records. Storage writes them to
   `storage.log_rule_count_minute` in the same transaction as the `COPY`. So the counts are exact: a retried batch
   is counted once, and a restart loses nothing.
4. **Prefilter.** The rule set indexes its rules by the services and the lowest level they can match. A line is tested
   only against the rules that could match it.
5. **The check.** The evaluator runs every 30 seconds, as the built-in rules do. It reads one indexed query over the
   small count table for all rules, never the records. Its cost does not grow with the number of lines.
6. **How fast an alert fires.** A line is counted when it is written, and its rule is checked within 30 seconds.
7. **Absence** (count `<` N) works, because a quiet minute counts zero.
8. **A changed query** counts under a new rule version from the change. An absence rule does not fire until a full
   window has been counted under the new version.
9. **Dropped lines** (section 7) are never counted. The rule editor warns when a drop rule overlaps the rule's query.
10. **The preview** in the editor counts the last 24 hours, window by window. It goes through the planner of section 3
    with the editor's own access (ADR 0047). It reads the counts where the query allows it, and the records otherwise.

### 6. Event types

- **The template.** At ingestion the mapper keeps the message template of each line:
  - `{OriginalFormat}`, from Microsoft.Extensions.Logging;
  - `message_template.text`, from Serilog's OpenTelemetry sink.
- **The event type** is a 64-bit FNV-1a hash of the template text, in Core.
  - It needs no new dependency.
  - Its output is fixed by its specification, so stored types never change.
  - A line without a template has no type.
- **Storage.**
  - `storage.log_record` gains `event_type bigint`, with an index on `(event_type, timestamp)` per day partition.
  - The template text is kept once, in `storage.log_event_type`, with its first and last time seen. It is written per
    batch for the batch's distinct types, which are few.
- **Counts by type** come from section 8's counts. "New" means first seen within the range, read from the first-seen
  time, never found by a scan.
- **Old lines are not backfilled.** Types start at the upgrade, and the screen says since when.

### 7. Keep and drop rules

**Drop rules.**

- Ingestion keeps them in `ingestion.drop_rule`: a query and whether it is on. At most 50.
- They are compiled as in section 2 and applied in `LogPipeline.Accept`, before the bounded queue. So a dropped line
  costs less than a stored one.
- **A minimum level per ingestion key.**
  - It is a field of the key (Access, ADR 0008), returned in `IngestionKeyCheck`.
  - It is applied first: a single comparison.
- **Every dropped line is counted** in the data flow (ADR 0045), per key and rule, as "dropped by a rule". Nothing is
  lost without a trace.

**Keep rules.**

- Storage keeps them in `storage.log_keep_rule`: a query and a number of days from 15 to 400, in order. At most 20.
- Before a day partition is dropped for age, the cleanup copies that day's lines matching any rule into
  `storage.log_record_kept`:
  - The lines are copied once, in batches of 50,000 by id, with a pause between batches.
  - `storage.log_record_kept` has the same columns and indexes and a `keep_until` date, and is partitioned by the
    month of `keep_until`.
  - The copied lines' hour counts go to `storage.log_kept_count_hour`.
- **No deletes.** Expired months are dropped as whole partitions. Rows are never deleted from either table.
- **Search reads the kept lines** only when the range starts before the first day of the normal retention. The kept
  table holds only the matched lines, so it is small, and those reads keep the budgets.
- **The storage cap** counts kept lines too. Over it, the oldest normal days are dropped first, then the kept month
  that expires first.

**The path of a line:**

```mermaid
flowchart LR
    A[OTLP batch] --> B{Below the key's<br/>minimum level?}
    B -- yes --> X[Dropped, counted]
    B -- no --> C{Matches a<br/>drop rule?}
    C -- yes --> X
    C -- no --> D[Template hashed<br/>to its event type]
    D --> Q[(Bounded queue)]
    Q --> M[Alert rules matched<br/>in memory]
    M --> W[One transaction: COPY of the lines,<br/>their counts, the rule counts]
    W --> L[Live]
    W --> K[Cleanup: keep rules copy,<br/>then the day is dropped]
```

### 8. Counts by host, event type, and property

Two new tables, in daily partitions like ADR 0015's, are written with the counts of ADR 0015 in the batch's
transaction:

- **`storage.log_group_count_minute`**: per minute, environment, service, severity, and dimension, where the dimension
  is the host or the event type.
- **`storage.log_group_count_hour`**: the same per hour, plus each indexed property's values.
  - Each property keeps at most 1,000 distinct values per hour. The rest are counted as one "other" row, and the screen
    says the property has more values.

**Percentiles of an indexed number.**

- Each hour, service, and property gets a sparse histogram with buckets that grow by 2^(1/16), plus exact count, sum,
  minimum, and maximum.
- Histograms merge exactly over any range. A percentile is within 2.2% of the true value. The count, average,
  minimum, and maximum are exact.

**Grouping.**

- `GET /api/v1/logs/groups` takes the stage of section 1 and the filters of `GET /api/v1/logs`.
- It reads these counts for the dimensions they keep, over any range.
- For any other property, it reads the records up to 24 hours, within the limit of section 3. The answer has at most
  20 groups and "the rest", and at most 500 buckets.

**Suggestions** for the query bar come from `storage.log_property_hour`: names seen per hour and service, with up to 20
recent values each, written per batch. They never come from scanning lines.

### 9. Budgets

These are added to ADR 0015. They are server time at the 95th percentile on its reference installation and volume.
Counts keep them at ten times that volume.

| Request | Budget |
| --- | --- |
| The first page of any query the planner accepts, any range | 100 ms |
| Counts and charts by time, level, service, environment, host, event type, or indexed property, any range, with `NOT`, `OR`, and `in` on those | 100 ms |
| A query or grouping with checked terms, within `Query.MaxCheckedRecords` | 300 ms |
| Percentiles of an indexed number, any range | 200 ms |
| Parsing and planning, the estimate included | 5 ms |
| Suggestions | 30 ms |
| The Event types list, any range | 100 ms |
| One check of every log rule, at 200 rules | 20 ms |
| The preview of a rule or a keep rule, over 24 hours | 300 ms |
| Accepting an OTLP batch, with the key's level and 50 drop rules | 10 ms, as before |

**On the write path:**

- At most 1 µs per line for each rule the prefilter leaves, with no allocations while matching.
- Drop rules, rule matching, and template hashing together cost at most 5% of the ingestion ceiling.
- Each indexed property costs at most 3%.
- **The ceiling** is the number of lines a second the reference installation stores without its queue growing. It is
  measured before section 1 is built and written into `scripts/benchmark/README.md`. It must be at least 1,000 lines a
  second, about 30 times the reference volume, and must not fall.

### 10. Proof

A request over its budget is a bug, as in ADR 0015.

- **`scripts/benchmark/measure.js`** gains a request for each row of section 9, including:
  - a query with `OR` and `NOT`;
  - a comparison on an indexed property;
  - a refused query;
  - each grouping.
- **A new `scripts/benchmark/ingest.js`** measures the ceiling three ways:
  - with no rules;
  - with 200 alert rules and 50 drop rules;
  - with 10 indexed properties.
- **Plan tests** (Testcontainers, `EXPLAIN`):
  - every operator reads its index and only its window's partitions;
  - counting reads the count tables;
  - nothing makes a sequential scan of `storage.log_record`.
- **The agreement test** of section 2.
- **Unit tests** check that matching and hashing allocate nothing (`GC.GetAllocatedBytesForCurrentThread`). Timings
  are left to the benchmark, because timings in unit tests are unreliable.
- **Count tests** compare every new count with a count of the records:
  - after writes, retries, and a restart;
  - after the cleanup and its copy.
- **The benchmark runs during a keep rule's copy**, so the copy cannot push searches over budget.

## Alternatives considered

- **Leave the parser in the Query module and give the other modules their own.** Drop, keep, and alert rules would
  each read queries a little differently, and the meaning of a query would drift between screens.
- **Run each alert rule as a query on every check, as Seq's signals do.** The cost grows with the number of rules
  times the volume. At 200 rules and 300 ms each, one check would take a minute.
- **Match alert rules on the Live stream after the write.** Cheaper to build, but counts would be lost on a restart,
  and a retried batch would be counted twice.
- **A trigram index (`pg_trgm`) on the message for `*word*`.**
  - The stock PostgreSQL image has it. But on the message it costs several times the write work and the size of the
    words index.
  - Infix wildcards stay checked terms within the limit. The numbers can reopen this.
- **Index every attribute value by hour, like words.** Every equality would be found in time order. But the write
  cost would grow with each line's attributes. Indexed properties cover the attributes people query most.
- **t-digest sketches for percentiles.** They are more complex to merge exactly, and their error depends on the data.
  A fixed log-scale histogram merges exactly and has a known error.
- **Delete expired kept lines, or keep them in the daily partitions.** Deletes leave dead rows that vacuum must clean,
  and slow every search of the hot table. Partitions by expiry month are dropped whole.
- **Drop lines only in the OpenTelemetry Collector.** The guide shows how, for those who want it. But Seq users expect
  to filter on the server, per key, and see what was dropped.
- **A separate search engine (ClickHouse, Elasticsearch).** Against ADRs 0003 and 0006: one PostgreSQL and no other
  services.
- **Approximate counts.** As in ADR 0015, an operations tool must not show a rounded number of errors. Only
  percentiles are approximate, with a stated error.

## Consequences

- A team can move from Seq to Veyra and keep how it searches, alerts, charts, and retains its logs. The Serilog guide
  says how (VEY-198).
- **The parser moves to Core,** and `LogQuery` gains a tree. Live's filter is replaced by the compiled predicate.
- **A query can be refused.** Some queries that Seq would run slowly, Veyra refuses with a hint. That is the price of
  the budgets, and the hint says how to ask instead.
- **The write path does more:** matching, hashing, and more counts in each batch's transaction. Budgets and the
  ceiling bound it, and the benchmark watches it.
- **Storage grows:** the group counts, the property catalog, the event types, and each indexed property's index. The
  benchmark records how much, and Settings → Logs shows each property's cost.
- **More pairs of sources must agree:** the counts and the records, the rule counts and the records, the kept lines
  and their counts. Tests compare them, and retention drops them together.
- **New settings,** each on the Settings screen (ADR 0017): `Query.MaxCheckedRecords`, the number of log rules, the
  indexed properties, the keep rules, the drop rules, and the minimum level per key.
- **The work is split** across VEY-195 (sections 1 to 4), VEY-196 (5), VEY-197 (8), VEY-198 (6), and VEY-199 (7).
  Section 9 binds each of them.
