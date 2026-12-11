-- Topology maps (ADR 0078): designed maps kept by people, each saved whole as one document with a version, so two
-- people editing one cannot overwrite each other. Telemetry never writes here.
CREATE TABLE query.topology_map (
    id       text        PRIMARY KEY,
    name     text        NOT NULL,
    -- Zones, blocks, lines, and dismissed suggestions; at most 1,000 blocks a map (TopologyMapRules).
    document jsonb       NOT NULL,
    version  bigint      NOT NULL,
    saved_at timestamptz NOT NULL,
    saved_by text        NOT NULL
);

-- A name is one map's whatever its case, so "Prod" and "prod" are never two maps.
CREATE UNIQUE INDEX topology_map_name ON query.topology_map (lower(name));

-- Whether the catalog kept on the dependency map was made into the first topology map: once, so a map deleted
-- afterwards is not made again.
CREATE TABLE query.topology_map_seeded (
    id        smallint    PRIMARY KEY CHECK (id = 1),
    seeded_at timestamptz NOT NULL
);
