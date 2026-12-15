-- Catch rules (ADR 0086): a browser app traces the clicks a rule names until it has caught enough or its time is up.
-- A rule of one browser keeps only the hash of its catch code. At most 10 active per app, checked when one is made.
CREATE TABLE ingestion.catch_rule (
    id               uuid        PRIMARY KEY,
    service          text        NOT NULL,
    environment      text        NOT NULL,
    action           text        NULL,
    route            text        NULL,
    only_mine        boolean     NOT NULL,
    code_hash        text        NULL,
    slower_than_ms   integer     NULL,
    failed_only      boolean     NOT NULL,
    max_traces       integer     NULL,
    ends_at          timestamptz NOT NULL,
    caught           integer     NOT NULL DEFAULT 0,
    created_by       uuid        NOT NULL,
    created_by_name  text        NOT NULL,
    created_at       timestamptz NOT NULL,
    stopped_at       timestamptz NULL,
    CHECK (only_mine = (code_hash IS NOT NULL))
);

CREATE INDEX catch_rule_app ON ingestion.catch_rule (service, environment, ends_at DESC);
