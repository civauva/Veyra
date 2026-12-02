-- The block a block is the same as (ADR 0055): its map ID, kind:environment:name, or null when it is itself.
ALTER TABLE query.topology_node ADD COLUMN same_as text;
