-- Calls between services and what they call (VEY-125, ADR 0043): one row per minute, environment, caller, target kind,
-- and target, added by the span writer in the transaction that stores the spans, as the ingest counts are. The
-- topology reads these rows, never the spans, so the map costs the same however many requests arrived.
CREATE TABLE storage.call_minute (
    minute      timestamptz NOT NULL,
    environment text,
    -- The calling service; for inbound rows, the service called.
    service     text        NOT NULL,
    -- 0 inbound, 1 service, 2 database, 3 messaging, 4 HTTP host (Veyra.Core.Topology.CallTargetKind).
    target_kind smallint    NOT NULL CHECK (target_kind BETWEEN 0 AND 4),
    -- Empty for inbound rows.
    target      text        NOT NULL,
    calls       bigint      NOT NULL,
    errors      bigint      NOT NULL,
    -- Calls by duration: up to 1, 2, 5, 10, 25, 50, 100, 250, 500, 1000, 2500, 5000, 10000 ms, and above.
    buckets     bigint[]    NOT NULL
) PARTITION BY RANGE (minute);

-- Rows outside every daily partition, from a sender with a badly wrong clock.
CREATE TABLE storage.call_minute_default PARTITION OF storage.call_minute DEFAULT;

-- One row per key, which the writer's upsert finds.
CREATE UNIQUE INDEX call_minute_key
    ON storage.call_minute (minute, service, target_kind, target, environment) NULLS NOT DISTINCT;
