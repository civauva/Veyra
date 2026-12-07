-- Event types (ADR 0060, section 6): each line written from a message template carries the template's 64-bit FNV-1a
-- hash, and the template's text is kept once, here, with when it was first and last seen. Lines stored before this
-- version have no type; types start at the upgrade.
ALTER TABLE storage.log_record ADD COLUMN event_type bigint;

-- type: reads this index, in every day partition, for any range. Lines without a type are left out of it.
CREATE INDEX log_record_event_type ON storage.log_record (event_type, timestamp) WHERE event_type IS NOT NULL;

CREATE TABLE storage.log_event_type (
    event_type bigint      PRIMARY KEY,
    template   text        NOT NULL,
    first_seen timestamptz NOT NULL,
    last_seen  timestamptz NOT NULL
);

-- "New" in a range is read from here, never found by a scan of the lines.
CREATE INDEX log_event_type_first_seen ON storage.log_event_type (first_seen);
