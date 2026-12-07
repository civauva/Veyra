-- Indexed properties (ADR 0060, section 4). An Admin chooses up to 10 attributes of log records, each indexed as text
-- or as a number. This table holds the choice; each day's partition of storage.log_record then gets a btree index per
-- property, named log_record_YYYYMMDD_prop_<hash>, built in the background without blocking writes, newest day first.
-- Removing a property drops its indexes the same way.
CREATE TABLE storage.log_indexed_property (
    name text PRIMARY KEY,
    kind text NOT NULL CHECK (kind IN ('text', 'number')),
    added_at timestamptz NOT NULL,
    added_by text NOT NULL
);
