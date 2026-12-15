-- Every call an AI agent makes to an MCP tool (ADR 0084), for the AI access monitor. The answer is exactly what the
-- agent got, masked as it was sent; it is kept 7 days and the rest of the row 90 days.
CREATE SCHEMA IF NOT EXISTS mcp;

CREATE TABLE mcp.agent_call (
    id           uuid        PRIMARY KEY,
    at           timestamptz NOT NULL,
    key_id       uuid        NOT NULL,
    key_name     text        NOT NULL,
    tool         text        NOT NULL,
    arguments    jsonb       NOT NULL,
    outcome      text        NOT NULL CHECK (outcome IN ('answered', 'refused', 'failed')),
    status       integer     NOT NULL,
    rows         integer     NOT NULL,
    bytes        integer     NOT NULL,
    masked       integer     NOT NULL,
    truncated    boolean     NOT NULL,
    duration_ms  integer     NOT NULL,
    answer       text
);

CREATE INDEX agent_call_at ON mcp.agent_call (at DESC);
CREATE INDEX agent_call_key_at ON mcp.agent_call (key_id, at DESC);
