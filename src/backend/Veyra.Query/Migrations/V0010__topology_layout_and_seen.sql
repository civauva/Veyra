-- How the map is laid out (ADR 0074): open, fixed, or fixed-new, saved with the catalog.
ALTER TABLE query.topology_saved ADD COLUMN layout text NOT NULL DEFAULT 'open';

-- Every block the map has seen (ADR 0074): what it was and when it was first and last seen, so a quiet block stays on
-- the map, faded, and the map can say what is new. Written by the map read, at most once an hour per block.
CREATE TABLE query.topology_seen (
    node_id       text        PRIMARY KEY,
    kind          text        NOT NULL,
    name          text        NOT NULL,
    environment   text,
    -- entry, services, or data.
    map_column    text        NOT NULL,
    host          text,
    label         text        NOT NULL,
    href          text,
    first_seen_at timestamptz NOT NULL,
    seen_at       timestamptz NOT NULL
);

-- The map reads the blocks seen in the last 7 days, and since when blocks are remembered.
CREATE INDEX topology_seen_seen_at ON query.topology_seen (seen_at);
CREATE INDEX topology_seen_first_seen_at ON query.topology_seen (first_seen_at);
