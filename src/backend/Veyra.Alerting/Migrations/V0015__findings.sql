-- Findings (VEY-208, ADR 0067; ADR 0020's Findings table): what the reads of a block found, such as a SQL Server's
-- settings, storage, and indexes, and its tuning advice, with when each was first and last found. The advice sweep of
-- the Query module replaces a block's findings of one source on every read; what the read no longer finds is gone.
-- The Advice list reads this table beside the open advice alerts and the N+1 findings.
CREATE TABLE alerting.finding (
    -- Who found it: 'SqlServer' (server, configuration, storage, indexes) or 'Tuning'
    -- (Veyra.Core.Advice.FindingSources).
    source       text             NOT NULL CHECK (source IN ('SqlServer', 'Tuning')),
    -- '' when the block's telemetry names no environment, so the key below needs no NULL handling.
    environment  text             NOT NULL,
    block_kind   text             NOT NULL CHECK (block_kind IN ('service', 'host', 'database', 'container', 'check')),
    -- For a database server, its engine and server, such as 'microsoft.sql_server sql-01'.
    block_name   text             NOT NULL,
    -- What makes it the same finding from one read to the next, at most 400 characters.
    key          text             NOT NULL CHECK (length(key) BETWEEN 1 AND 400),
    -- The database or other part it is about; NULL for the whole block.
    part         text,
    title        text             NOT NULL,
    why          text             NOT NULL,
    fix          text             NOT NULL,
    -- A statement for a person to review and run, such as CREATE INDEX; NULL without one.
    script       text,
    severity     text             NOT NULL CHECK (severity IN ('warning', 'advice')),
    -- The share of the server's statement time fixing it can save, from 0 to 1; NULL without an honest one.
    impact       double precision CHECK (impact BETWEEN 0 AND 1),
    -- The app path that shows it, without a time range.
    link         text             NOT NULL,
    first_seen   timestamptz      NOT NULL,
    last_seen    timestamptz      NOT NULL,
    -- When a read of its block no longer found it; NULL while it is found.
    gone_at      timestamptz,
    -- When it was found again after it was gone; its first_seen stays.
    came_back_at timestamptz,
    PRIMARY KEY (source, environment, block_kind, block_name, key)
);

COMMENT ON TABLE alerting.finding IS
    'Findings of the reads of a block, with first and last sighting (ADR 0067); kept 90 days after they are gone.';

-- The Advice list reads only what is found now; the newest first when it sorts so.
CREATE INDEX finding_open ON alerting.finding (first_seen DESC) WHERE gone_at IS NULL;

-- The retention: gone findings are deleted 90 days after they went.
CREATE INDEX finding_gone_at ON alerting.finding (gone_at) WHERE gone_at IS NOT NULL;

-- The other two sources of the list, read the same way: open advice alerts, and N+1 findings that are not gone.
CREATE INDEX alert_open_advice ON alerting.alert (opened_at DESC) WHERE resolved_at IS NULL AND severity = 1;

CREATE INDEX n_plus_one_finding_open ON alerting.n_plus_one_finding (first_seen DESC) WHERE gone_at IS NULL;
