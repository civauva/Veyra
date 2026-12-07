-- Counts of log lines by host and by the values of indexed properties, and sketches of indexed numbers (ADR 0060,
-- section 8), so Explore counts and charts by them over any range without reading the lines. The log writer adds each
-- batch in the same transaction as its COPY, as it adds the counts of ADR 0015. The tables have the daily partitions
-- of storage.log_record and are dropped with them.
--
-- A row's dimension is 1 for the host, its name empty, and 3 for an indexed property, its name the property's.
-- Number 2 is kept for the event type (section 6). A property keeps at most 1,000 values an hour per service and
-- environment; the lines of further values are counted under a NULL value, which the screens call "other".
CREATE TABLE storage.log_group_count_minute (
    minute       timestamptz NOT NULL,
    environment  text,
    service_name text        NOT NULL,
    severity     smallint    NOT NULL,
    block_kind   smallint    NOT NULL,
    dimension    smallint    NOT NULL,
    name         text        NOT NULL,
    value        text,
    records      bigint      NOT NULL
) PARTITION BY RANGE (minute);

CREATE TABLE storage.log_group_count_hour (
    hour         timestamptz NOT NULL,
    environment  text,
    service_name text        NOT NULL,
    severity     smallint    NOT NULL,
    block_kind   smallint    NOT NULL,
    dimension    smallint    NOT NULL,
    name         text        NOT NULL,
    value        text,
    records      bigint      NOT NULL
) PARTITION BY RANGE (hour);

-- The values of an indexed number per hour, in buckets that grow by 2^(1/16), each with its exact count, sum, least,
-- and greatest value. Buckets merge exactly over any range, so a percentile is within 2.2% and the count, average,
-- least, and greatest values are exact.
CREATE TABLE storage.log_number_hour (
    hour         timestamptz      NOT NULL,
    environment  text,
    service_name text             NOT NULL,
    severity     smallint         NOT NULL,
    block_kind   smallint         NOT NULL,
    name         text             NOT NULL,
    bucket       integer          NOT NULL,
    records      bigint           NOT NULL,
    total        double precision NOT NULL,
    least        double precision NOT NULL,
    most         double precision NOT NULL
) PARTITION BY RANGE (hour);

CREATE TABLE storage.log_group_count_minute_default PARTITION OF storage.log_group_count_minute DEFAULT;
CREATE TABLE storage.log_group_count_hour_default PARTITION OF storage.log_group_count_hour DEFAULT;
CREATE TABLE storage.log_number_hour_default PARTITION OF storage.log_number_hour DEFAULT;

-- One row per key, which the writer's upserts find.
CREATE UNIQUE INDEX log_group_count_minute_key
    ON storage.log_group_count_minute
        (minute, service_name, severity, environment, block_kind, dimension, name, value) NULLS NOT DISTINCT;
CREATE UNIQUE INDEX log_group_count_hour_key
    ON storage.log_group_count_hour
        (hour, service_name, severity, environment, block_kind, dimension, name, value) NULLS NOT DISTINCT;
CREATE UNIQUE INDEX log_number_hour_key
    ON storage.log_number_hour
        (hour, service_name, severity, environment, block_kind, name, bucket) NULLS NOT DISTINCT;

-- A grouping reads one dimension and name over a window.
CREATE INDEX log_group_count_minute_name ON storage.log_group_count_minute (dimension, name, minute);
CREATE INDEX log_group_count_hour_name ON storage.log_group_count_hour (dimension, name, hour);
CREATE INDEX log_number_hour_name ON storage.log_number_hour (name, hour);

-- When the counts began: earlier lines were never counted, so a window that starts before reads the lines instead.
CREATE TABLE storage.log_group_counts_started (
    started timestamptz NOT NULL
);

INSERT INTO storage.log_group_counts_started (started) VALUES (now());
