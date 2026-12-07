-- Where each service runs (ADR 0068): one row per environment, service, and host its spans named, with the minute they
-- last named it. The span writer keeps it in the transaction that stores the spans, as it adds the call counts, and
-- moves last_seen only forward, so a row is rewritten at most once a minute. The map reads it to frame a service that
-- sends no metrics on its host. Rows not seen for 7 days, as long as the spans are kept, are deleted.
CREATE TABLE storage.service_host (
    environment text,
    service     text        NOT NULL,
    host        text        NOT NULL,
    last_seen   timestamptz NOT NULL
);

-- One row per key, which the writer's upsert finds.
CREATE UNIQUE INDEX service_host_key ON storage.service_host (service, host, environment) NULLS NOT DISTINCT;

-- The rows seen since a time, which the map reads, and the old ones retention deletes.
CREATE INDEX service_host_last_seen ON storage.service_host (last_seen);
