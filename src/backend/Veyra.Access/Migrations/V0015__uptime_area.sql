-- The Uptime area (VEY-144, ADR 0049). The built-in team keeps today's access, so its people may read and edit uptime
-- checks as their role allows; other teams start without it, and an Admin opens it for them.
UPDATE access.team
SET areas = areas || '{"uptime": "edit"}'::jsonb
WHERE built_in;
