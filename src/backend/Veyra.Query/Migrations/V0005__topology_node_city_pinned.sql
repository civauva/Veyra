-- A block pinned to its lot in the city (VEY-155, ADR 0052): saved with the rest of the catalog, so the map's edit mode
-- and the city's write one draft.
ALTER TABLE query.topology_node ADD COLUMN city_pinned boolean NOT NULL DEFAULT false;
