-- Uptime checks (VEY-144, ADR 0049): what Veyra checks itself, and the Windows services agents watch. A check holds
-- its settings and its state; its runs and its outages have tables of their own.
CREATE TABLE uptime.uptime_check (
    id                     uuid        PRIMARY KEY,
    environment            text        NOT NULL,
    name                   text        NOT NULL,
    kind                   text        NOT NULL
        CHECK (kind IN ('http', 'tcp', 'dns', 'ping', 'windows-service')),
    -- A URL, a host and port, a name, a host to ping, or the host a Windows service runs on.
    target                 text        NOT NULL,
    -- The Windows service, by its key name or its display name.
    service                text,
    -- HTTP: the status codes that count as up, such as 200-399, and the text the body must hold.
    expect_status          text,
    keyword                text,
    -- DNS: the address the name must resolve to.
    expect_address         text,
    interval_seconds       integer     NOT NULL,
    timeout_seconds        integer     NOT NULL,
    failures_to_down       integer     NOT NULL,
    enabled                boolean     NOT NULL DEFAULT true,
    -- Whether the check is a block of the topology map, with its state as its health.
    on_map                 boolean     NOT NULL DEFAULT false,
    created_at             timestamptz NOT NULL,
    created_by             text        NOT NULL,
    updated_at             timestamptz NOT NULL,
    updated_by             text        NOT NULL,
    -- The state: 0 waiting, 1 up, 2 down, 3 paused (Veyra.Core.Uptime.UptimeState).
    state                  smallint    NOT NULL DEFAULT 0,
    state_since            timestamptz,
    -- Failures in a row since the last success.
    failures               integer     NOT NULL DEFAULT 0,
    last_run_at            timestamptz,
    last_ms                integer,
    last_detail            text,
    certificate_expires_at timestamptz
);

CREATE UNIQUE INDEX uptime_check_name ON uptime.uptime_check (environment, lower(name));

-- The runner asks for the network checks that are due.
CREATE INDEX uptime_check_due ON uptime.uptime_check (last_run_at NULLS FIRST)
    WHERE enabled AND kind <> 'windows-service';

-- A service event finds its checks by host.
CREATE INDEX uptime_check_service_host ON uptime.uptime_check (lower(target))
    WHERE kind = 'windows-service';

-- Every run of a check, and every event of a Windows service. An event the agent sends again, when its Collector
-- reads the event log from the beginning, has the same time and is kept once.
CREATE TABLE uptime.check_result (
    check_id uuid        NOT NULL REFERENCES uptime.uptime_check (id) ON DELETE CASCADE,
    at       timestamptz NOT NULL,
    ok       boolean     NOT NULL,
    ms       integer,
    detail   text,
    PRIMARY KEY (check_id, at)
);

-- Old results are deleted by time.
CREATE INDEX check_result_at ON uptime.check_result (at);

-- The times a check was down. An outage without an end is still going on.
CREATE TABLE uptime.check_outage (
    check_id   uuid        NOT NULL REFERENCES uptime.uptime_check (id) ON DELETE CASCADE,
    started_at timestamptz NOT NULL,
    ended_at   timestamptz,
    detail     text,
    PRIMARY KEY (check_id, started_at)
);

CREATE INDEX check_outage_ended_at ON uptime.check_outage (ended_at);
