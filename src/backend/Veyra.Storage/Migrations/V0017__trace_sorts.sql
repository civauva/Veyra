-- The trace list sorts by every column (VEY-165, ADR 0057).

-- How many spans each trace has, per day of the spans' start, added by the span writer in the transaction that stores
-- the spans, as the call counts are. A trace's count is the sum of its days. The list reads it to order and filter by
-- span count among the newest traces of a window, where counting the spans themselves would read every span of
-- thousands of traces. Daily partitions like the spans', dropped with them.
CREATE TABLE storage.trace_spans (
    -- Midnight UTC of the day the counted spans started on.
    day      timestamptz NOT NULL,
    trace_id bytea       NOT NULL,
    spans    integer     NOT NULL
) PARTITION BY RANGE (day);

-- Counts of spans outside every daily partition, from a sender with a badly wrong clock.
CREATE TABLE storage.trace_spans_default PARTITION OF storage.trace_spans DEFAULT;

-- One row per trace and day, which the writer's upsert finds and the list looks a trace up by.
CREATE UNIQUE INDEX trace_spans_key ON storage.trace_spans (trace_id, day);

-- The trace list by duration, either way. Like the other root-span indexes (V0006, V0013) it is partial on root spans,
-- so other spans never touch it, and it holds every column the list shows, so a page is read from it alone, in order.
CREATE INDEX span_root_duration ON storage.span (duration_us DESC, trace_id DESC, span_id DESC)
    INCLUDE (start_time, service_name, environment, name, status)
    WHERE parent_span_id IS NULL;

-- The trace list by operation, either way; within one operation the newest come first, as in the list by service,
-- which the service index of V0006 already holds.
CREATE INDEX span_root_name ON storage.span (name, start_time DESC, span_id DESC)
    INCLUDE (trace_id, service_name, environment, duration_us, status)
    WHERE parent_span_id IS NULL;

-- The spans stored before this version are counted now. The counts get the same daily partitions as the spans first,
-- so retention drops them together and no day's counts are left in the default partition.
DO $$
DECLARE
    partition record;
    day       date;
BEGIN
    FOR partition IN
        SELECT child.relname
        FROM pg_inherits
        JOIN pg_class AS child ON child.oid = pg_inherits.inhrelid
        JOIN pg_class AS parent ON parent.oid = pg_inherits.inhparent
        JOIN pg_namespace ON pg_namespace.oid = parent.relnamespace
        WHERE pg_namespace.nspname = 'storage'
          AND parent.relname = 'span'
          AND child.relname ~ '^span_[0-9]{8}$'
    LOOP
        day := to_date(substring(partition.relname FROM 6), 'YYYYMMDD');

        EXECUTE format(
            'CREATE TABLE storage.%I PARTITION OF storage.trace_spans FOR VALUES FROM (%L) TO (%L)',
            'trace_spans_' || to_char(day, 'YYYYMMDD'),
            day::text || ' 00:00:00+00',
            (day + 1)::text || ' 00:00:00+00');
    END LOOP;
END $$;

INSERT INTO storage.trace_spans (day, trace_id, spans)
SELECT date_trunc('day', start_time, 'UTC'), trace_id, count(*)
FROM storage.span
GROUP BY 1, 2;
