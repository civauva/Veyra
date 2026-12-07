-- Veyra chooses the indexed properties from the queries people run (ADR 0063). An Admin pins a property so it is always
-- indexed, or forbids one so it never is; the others are chosen once an hour, within the budget, from the uses below.

-- How each property came to be indexed, and why, as Settings -> Logs shows it. A row an Admin added before is pinned.
ALTER TABLE storage.log_indexed_property
    ADD COLUMN pinned boolean NOT NULL DEFAULT true,
    ADD COLUMN reason text,
    ADD COLUMN replaces text;

ALTER TABLE storage.log_indexed_property ALTER COLUMN pinned DROP DEFAULT;

-- Properties an Admin forbade: never chosen automatically.
CREATE TABLE storage.log_property_forbidden (
    name text PRIMARY KEY,
    forbidden_at timestamptz NOT NULL,
    forbidden_by text NOT NULL
);

-- What queries asked of each property, per day: written once a minute from memory and kept 30 days. A comparison with
-- a number is a number use; a comparison with text or a prefix is a text use.
CREATE TABLE storage.log_property_use (
    day date NOT NULL,
    name text NOT NULL,
    kind text NOT NULL CHECK (kind IN ('text', 'number')),
    queries integer NOT NULL,
    refusals integer NOT NULL,
    checked_records bigint NOT NULL,
    PRIMARY KEY (day, name, kind)
);
