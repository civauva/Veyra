-- What a check watches (VEY-150): a service that sends telemetry, or a host. The service's or host's page lists its
-- checks, and the topology map draws a line from a check it shows to what it watches.
ALTER TABLE uptime.uptime_check
    ADD COLUMN watches_kind text CHECK (watches_kind IN ('service', 'host')),
    ADD COLUMN watches_name text,
    ADD CONSTRAINT uptime_check_watches_whole CHECK ((watches_kind IS NULL) = (watches_name IS NULL));

-- A Windows service check watches the host it runs on.
UPDATE uptime.uptime_check
SET watches_kind = 'host', watches_name = target
WHERE kind = 'windows-service';

-- A service's or host's page asks for the checks that watch it.
CREATE INDEX uptime_check_watches ON uptime.uptime_check (watches_kind, lower(watches_name))
    WHERE watches_kind IS NOT NULL;
