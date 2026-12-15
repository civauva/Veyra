-- A SQL Server someone watches now (ADR 0085): its agent reads the live view every few seconds until the watch ends.
-- One row per server; a watch that ended is left until the next one replaces it, and goes with its server.
CREATE TABLE agents.sql_server_watch (
    server_id uuid PRIMARY KEY REFERENCES agents.sql_server (id) ON DELETE CASCADE,
    started_at timestamptz NOT NULL,
    started_by text NOT NULL,
    until timestamptz NOT NULL
);
