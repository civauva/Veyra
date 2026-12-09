-- One arrangement for the map and the city (VEY-224): where each group stands and how large it is, and where each
-- block stands inside its group, per grouping. Saved whole with the topology catalog.
CREATE TABLE query.topology_group_place (
    -- 'system', 'host', or 'environment'.
    grouping    text             NOT NULL,
    -- A system's ID, 'host:<name>', 'environment:<name>', 'none', or 'outside'.
    group_id    text             NOT NULL,
    x           double precision NOT NULL,
    y           double precision NOT NULL,
    width       double precision NOT NULL,
    height      double precision NOT NULL,
    -- What an environment's group is called in both pictures; null for its own name.
    label       text,
    updated_at  timestamptz      NOT NULL,
    PRIMARY KEY (grouping, group_id)
);

CREATE TABLE query.topology_block_place (
    grouping    text             NOT NULL,
    node_id     text             NOT NULL,
    -- The group it was placed in; the place counts only while the block is still in it.
    group_id    text             NOT NULL,
    -- From the group's corner, in map units.
    x           double precision NOT NULL,
    y           double precision NOT NULL,
    updated_at  timestamptz      NOT NULL,
    PRIMARY KEY (grouping, node_id)
);
