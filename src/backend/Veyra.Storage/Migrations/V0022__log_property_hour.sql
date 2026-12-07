-- The property catalog (ADR 0060, section 8): the names of log attributes seen per hour, environment, and block, how
-- many records carried each, and up to 20 of their newest values. The log writer adds each batch in the same
-- transaction as its COPY, so the query bar suggests names and values from here and never reads the records. Its rows
-- carry the block and the environment, so a person is suggested only what their teams see (ADR 0047). It has the
-- daily partitions of storage.log_record and is dropped with them; days written before this migration have no
-- catalog.
CREATE TABLE storage.log_property_hour (
    hour         timestamptz NOT NULL,
    environment  text,
    service_name text        NOT NULL,
    -- Veyra.Core.Alerts.AlertBlockKind, as in storage.log_record.
    block_kind   smallint    NOT NULL,
    name         text        NOT NULL,
    records      bigint      NOT NULL,
    "values"     text[]      NOT NULL
) PARTITION BY RANGE (hour);

CREATE TABLE storage.log_property_hour_default PARTITION OF storage.log_property_hour DEFAULT;

-- One row per key, which the writer's upsert finds, and which suggestions of names read by the hour.
CREATE UNIQUE INDEX log_property_hour_key
    ON storage.log_property_hour (hour, service_name, block_kind, name, environment) NULLS NOT DISTINCT;

-- Suggestions of one property's values read its rows by name and hour.
CREATE INDEX log_property_hour_name ON storage.log_property_hour (name, hour);
