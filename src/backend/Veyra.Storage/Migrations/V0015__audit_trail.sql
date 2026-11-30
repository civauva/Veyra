-- The audit trail (VEY-100, ADR 0041): the records applications send about who did what, kept apart from the logs,
-- append-only, in a hash chain, and partitioned by month so retention drops whole months.
CREATE TABLE storage.audit_record (
    -- The record's number in the chain: one more than the record before it.
    sequence            bigint      NOT NULL,
    -- When Veyra stored and chained it; the partition key, so retention follows the chain's order.
    chained_at          timestamptz NOT NULL,
    -- When it happened, as the sender recorded it; the screen's window.
    time                timestamptz NOT NULL,
    service_name        text        NOT NULL,
    environment         text,
    -- event.name, such as audit.role.granted.
    action              text        NOT NULL,
    -- enduser.id, audit.target, and audit.outcome.
    actor               text,
    target              text,
    outcome             text,
    body                text        NOT NULL,
    trace_id            text,
    span_id             text,
    attributes          jsonb       NOT NULL,
    resource_attributes jsonb       NOT NULL,
    -- SHA-256 of the previous hash and this record's content, as 64 hexadecimal characters.
    previous_hash       text        NOT NULL,
    hash                text        NOT NULL,
    PRIMARY KEY (sequence, chained_at)
) PARTITION BY RANGE (chained_at);

-- Catches a record outside every monthly partition, so none is refused. Retention never drops it.
CREATE TABLE storage.audit_record_default PARTITION OF storage.audit_record DEFAULT;

-- The screen: newest first within a window, and its filters.
CREATE INDEX audit_record_time ON storage.audit_record (time DESC, sequence DESC);
CREATE INDEX audit_record_actor ON storage.audit_record (actor, time DESC);
CREATE INDEX audit_record_action ON storage.audit_record (action text_pattern_ops, time DESC);

-- No code path in Veyra changes or removes a record: only retention drops whole months (ADR 0041).
CREATE FUNCTION storage.audit_record_refuse_change() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION 'The audit trail is append-only: records are never changed or deleted (ADR 0041).'
        USING ERRCODE = 'insufficient_privilege';
END;
$$;

CREATE TRIGGER audit_record_append_only
    BEFORE UPDATE OR DELETE ON storage.audit_record
    FOR EACH ROW EXECUTE FUNCTION storage.audit_record_refuse_change();

-- The chain's head and start, in one row. Writers lock it, so two Veyra instances never chain at once. The start
-- moves when retention drops a month: the last record dropped becomes the hash the rest is checked from.
CREATE TABLE storage.audit_chain (
    id             smallint PRIMARY KEY CHECK (id = 1),
    head_sequence  bigint   NOT NULL,
    head_hash      text     NOT NULL,
    start_sequence bigint   NOT NULL,
    start_hash     text     NOT NULL,
    -- The retention the last maintenance applied, so a change of it is recorded in the trail.
    retention_days integer
);

INSERT INTO storage.audit_chain (id, head_sequence, head_hash, start_sequence, start_hash)
VALUES (1, 0, repeat('0', 64), 0, repeat('0', 64));

-- The checks of the chain, newest kept for the screen's badge.
CREATE TABLE storage.audit_check (
    at            timestamptz PRIMARY KEY,
    records       bigint      NOT NULL,
    intact        boolean     NOT NULL,
    first_bad     bigint,
    last_sequence bigint,
    last_hash     text
);
