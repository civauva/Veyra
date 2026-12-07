-- Lines kept longer by a keep rule keep their event type too (ADR 0060 sections 6 and 7), so a search over kept days
-- reads the same columns as one over the normal days, and type: finds kept lines through the same kind of index.
ALTER TABLE storage.log_record_kept ADD COLUMN event_type bigint;

CREATE INDEX log_record_kept_event_type
    ON storage.log_record_kept (event_type, timestamp)
    WHERE event_type IS NOT NULL;
