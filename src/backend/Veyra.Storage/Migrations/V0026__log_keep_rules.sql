-- Keep rules (ADR 0060 section 7): lines that match a rule are kept longer than the normal retention.

-- The rules, in order: a line takes the days of the first rule it matches. At most 20.
CREATE TABLE storage.log_keep_rule (
    id         uuid        PRIMARY KEY,
    position   integer     NOT NULL,
    query      text        NOT NULL,
    -- Veyra.Core.LogQueries.LogQueryParser.GrammarVersion, so a rule is read again when the grammar changes.
    grammar    integer     NOT NULL,
    days       integer     NOT NULL CHECK (days BETWEEN 15 AND 400),
    created_at timestamptz NOT NULL,
    updated_at timestamptz NOT NULL
);

CREATE UNIQUE INDEX log_keep_rule_position ON storage.log_keep_rule (position);

-- The kept lines: the columns of storage.log_record and the day they may go. Partitioned by the month of keep_until,
-- so an expired month is dropped whole and no row is ever deleted. Partitions are made by the copy, as it needs them.
CREATE TABLE storage.log_record_kept (
    id                  bigint      NOT NULL,
    timestamp           timestamptz NOT NULL,
    observed_at         timestamptz NOT NULL,
    severity            smallint    NOT NULL,
    severity_text       text,
    body                text        NOT NULL,
    service_name        text        NOT NULL,
    environment         text,
    trace_id            text,
    span_id             text,
    attributes          jsonb       NOT NULL,
    resource_attributes jsonb       NOT NULL,
    block_kind          smallint    NOT NULL,
    host_name           text,
    keep_until          date        NOT NULL
) PARTITION BY RANGE (keep_until);

-- The indexes of storage.log_record that searches read, so a search of kept lines keeps its budget.
CREATE INDEX log_record_kept_time ON storage.log_record_kept (timestamp DESC, id DESC);
CREATE INDEX log_record_kept_service_time ON storage.log_record_kept (service_name, timestamp DESC);
CREATE INDEX log_record_kept_host_time ON storage.log_record_kept (host_name, timestamp DESC);
CREATE INDEX log_record_kept_trace ON storage.log_record_kept (trace_id) WHERE trace_id IS NOT NULL;
CREATE INDEX log_record_kept_terms ON storage.log_record_kept USING gin (storage.log_terms(body, timestamp));
CREATE INDEX log_record_kept_attributes ON storage.log_record_kept USING gin (attributes jsonb_path_ops);

-- The kept lines counted per hour, as storage.log_count_hour counts the normal ones, for the histogram and the counts
-- of a range before the normal retention. Partitioned and dropped with the kept lines.
CREATE TABLE storage.log_kept_count_hour (
    hour         timestamptz NOT NULL,
    environment  text,
    service_name text        NOT NULL,
    severity     smallint    NOT NULL,
    block_kind   smallint    NOT NULL,
    records      bigint      NOT NULL,
    keep_until   date        NOT NULL
) PARTITION BY RANGE (keep_until);

CREATE UNIQUE INDEX log_kept_count_hour_key
    ON storage.log_kept_count_hour (hour, service_name, severity, environment, block_kind, keep_until)
    NULLS NOT DISTINCT;

-- How far the copy of a day has come, so a copy that stopped resumes after its last batch and copies nothing twice.
-- The row goes with the day's partition.
CREATE TABLE storage.log_keep_copy (
    day      date   PRIMARY KEY,
    up_to_id bigint NOT NULL
);
