-- The Topology maps area (VEY-229, ADR 0078). Designed maps leave the Topology area, which keeps the observed
-- dependency map. Nobody's access changes with the upgrade: every team that opened the topology opens its maps too, to
-- View, as before, when only Admins changed them; an Admin gives a team Edit to let it design its own.
UPDATE access.team
SET areas = areas || '{"topology-maps": "view"}'::jsonb
WHERE areas ? 'topology'
  AND areas ->> 'topology' <> 'none';
