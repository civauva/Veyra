-- The hand-made part of the topology (VEY-125, ADR 0043): systems that group blocks, what someone set on a block
-- (its system, criticality, pinned position, or that it is hidden), and dependencies telemetry cannot see. Small, and
-- saved whole by an Editor's Save, so every person sees one map.
CREATE TABLE query.topology_system (
    id          text        PRIMARY KEY,
    name        text        NOT NULL UNIQUE,
    -- 'critical', 'normal', 'low', or NULL.
    criticality text,
    updated_at  timestamptz NOT NULL
);

CREATE TABLE query.topology_node (
    -- The block's map ID: 'kind:environment:name'.
    node_id     text        PRIMARY KEY,
    system_id   text        REFERENCES query.topology_system (id) ON DELETE SET NULL,
    criticality text,
    pinned_x    double precision,
    pinned_y    double precision,
    hidden      boolean     NOT NULL DEFAULT false,
    updated_at  timestamptz NOT NULL
);

CREATE TABLE query.topology_edge (
    from_node   text        NOT NULL,
    to_node     text        NOT NULL,
    -- 'calls', 'reads', 'writes', 'runs-on', or 'feeds'.
    kind        text        NOT NULL,
    criticality text,
    note        text,
    updated_at  timestamptz NOT NULL,
    PRIMARY KEY (from_node, to_node, kind)
);

-- Who saved the catalog last and when, for the screen.
CREATE TABLE query.topology_saved (
    id       smallint    PRIMARY KEY CHECK (id = 1),
    saved_at timestamptz NOT NULL,
    saved_by text        NOT NULL
);
