-- Sample calls per line (VEY-214, ADR 0069): per minute, environment, caller, target kind, and target, the slowest
-- call (sample 0) and the newest failed call (sample 1), written with the counts in the transaction that stores the
-- spans. At most two rows per row of storage.call_minute, so the table grows with the lines, not with the traffic.
CREATE TABLE storage.call_sample (
    minute      timestamptz      NOT NULL,
    environment text,
    service     text             NOT NULL,
    target_kind smallint         NOT NULL CHECK (target_kind BETWEEN 1 AND 4),
    target      text             NOT NULL,
    -- 0 the slowest call of the minute, 1 its newest failed call.
    sample      smallint         NOT NULL CHECK (sample BETWEEN 0 AND 1),
    start       timestamptz      NOT NULL,
    trace_id    text             NOT NULL,
    span_id     text             NOT NULL,
    duration_ms double precision NOT NULL,
    failed      boolean          NOT NULL,
    name        text             NOT NULL,
    -- Whether db.query.summary named it, so its name holds no SQL text (ADR 0047).
    summarized  boolean          NOT NULL,
    route       text,
    status      text,
    message     text
) PARTITION BY RANGE (minute);

-- Rows outside every daily partition, from a sender with a badly wrong clock.
CREATE TABLE storage.call_sample_default PARTITION OF storage.call_sample DEFAULT;

-- One row per key and sample, which the writer's upsert finds and a line's read ranges over.
CREATE UNIQUE INDEX call_sample_key
    ON storage.call_sample (service, target_kind, target, environment, minute, sample) NULLS NOT DISTINCT;
