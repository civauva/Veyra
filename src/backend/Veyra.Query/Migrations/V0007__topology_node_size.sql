-- The size someone gave a block's card on the map (VEY-169), in map units; null for the card's own size.
ALTER TABLE query.topology_node ADD COLUMN size_width double precision;
ALTER TABLE query.topology_node ADD COLUMN size_height double precision;
