-- N+1 findings (VEY-99, ADR 0039): each route and statement that one request of a service ran ten times or more, as
-- the reads of the newest traces every five minutes found it, kept 90 days after it was last found. The service screen
-- reads this table, never the traces, for when a finding started and whether it is gone.
CREATE TABLE alerting.n_plus_one_finding (
    -- '' for a service that names no environment or method, so the key below needs no NULL handling.
    environment  text        NOT NULL,
    service      text        NOT NULL,
    method       text        NOT NULL,
    route        text        NOT NULL,
    -- The statement, cut to 500 characters.
    statement    text        NOT NULL,
    first_seen   timestamptz NOT NULL,
    last_seen    timestamptz NOT NULL,
    -- The most calls of the statement in one request ever found, and in the latest read that found it.
    most_calls   integer     NOT NULL,
    latest_calls integer     NOT NULL,
    -- How many reads found it.
    reads        integer     NOT NULL,
    -- When a read of the service found it no longer repeated; NULL while it is found.
    gone_at      timestamptz,
    -- When it was found again after it was gone.
    came_back_at timestamptz,
    PRIMARY KEY (service, environment, method, route, statement)
);

-- The retention, and the reads of a window.
CREATE INDEX n_plus_one_finding_last_seen ON alerting.n_plus_one_finding (last_seen);
