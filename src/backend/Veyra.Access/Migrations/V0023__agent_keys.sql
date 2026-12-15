-- Keys AI agents read Veyra with over MCP (ADR 0084). Each is stored as its SHA-256 hash only. The key reads with its
-- team's areas and scope as a Viewer; deleting the team deletes its keys, so no key outlives the access it was given.
CREATE TABLE access.agent_key (
    id                    uuid        PRIMARY KEY,
    name                  text        NOT NULL CHECK (length(name) BETWEEN 1 AND 100),
    team_id               uuid        NOT NULL REFERENCES access.team (id) ON DELETE CASCADE,
    show_sql_text         boolean     NOT NULL,
    show_log_bodies       boolean     NOT NULL,
    show_request_details  boolean     NOT NULL,
    show_source_code      boolean     NOT NULL,
    -- Addresses or networks such as 10.0.0.0/8 the agent may come from; empty for any.
    allowed_networks      text[]      NOT NULL CHECK (cardinality(allowed_networks) <= 20),
    expires_at            timestamptz NOT NULL,
    -- "vya_" plus the first eight characters of the random part, so people can tell keys apart.
    display_prefix        text        NOT NULL,
    key_hash              bytea       NOT NULL UNIQUE,
    created_by            uuid        NOT NULL REFERENCES access.user_account (id),
    created_at            timestamptz NOT NULL,
    last_used_at          timestamptz,
    revoked_at            timestamptz,
    CHECK (expires_at <= created_at + interval '90 days 1 minute')
);
