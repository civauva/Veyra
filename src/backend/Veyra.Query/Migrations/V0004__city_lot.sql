-- The City's lots (VEY-152, ADR 0052): each block's lot per grouping and environment, so the city never moves when a
-- block appears. A read gives a new block the first free lot of its district; a block unseen for 7 days frees its lot,
-- unless someone pinned it there.
CREATE TABLE query.city_lot (
    -- 'system', 'host', or 'environment'.
    grouping    text        NOT NULL,
    -- The environment the city is of, or '' for every one.
    scope       text        NOT NULL,
    -- The block's map ID: 'kind:environment:name'.
    node_id     text        NOT NULL,
    -- A group's ID, 'none', or 'outside'.
    district    text        NOT NULL,
    lot         integer     NOT NULL CHECK (lot >= 0),
    name        text        NOT NULL,
    kind        text        NOT NULL,
    environment text,
    seen_at     timestamptz NOT NULL,
    pinned      boolean     NOT NULL DEFAULT false,
    PRIMARY KEY (grouping, scope, node_id),
    UNIQUE (grouping, scope, district, lot)
);
