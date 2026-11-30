-- The topology catalog's version (ADR 0046): every save moves it on, and a save made from an older version is refused,
-- so the map's edit mode and Settings → Topology never overwrite each other. A catalog saved before has version 1.
ALTER TABLE query.topology_saved ADD COLUMN version bigint NOT NULL DEFAULT 1;

-- Every system ID ever saved (ADR 0046, ADR 0047): teams scope by system:<id>, so a system keeps its ID for life and an
-- ID is never given to another system after its own was removed.
CREATE TABLE query.topology_system_id (
    id             text        PRIMARY KEY,
    first_saved_at timestamptz NOT NULL
);

INSERT INTO query.topology_system_id (id, first_saved_at)
SELECT id, updated_at FROM query.topology_system;
