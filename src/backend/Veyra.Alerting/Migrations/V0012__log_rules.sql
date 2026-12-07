-- Alert rules on log queries (ADR 0060, section 5): an Editor saves a query, a window, and a count, and Veyra alerts
-- when the lines it matched in the window rise above or fall below the count. The log writer matches the rules as the
-- lines are written and counts them in storage.log_rule_count_minute under the rule's ID and the version of its query,
-- so the check reads the counts and never the records. A rule's alerts are those of alerting.alert whose rule is
-- 'log:' and its ID.
CREATE TABLE alerting.log_rule (
    id             uuid        PRIMARY KEY,
    name           text        NOT NULL,
    -- The query as it was typed, without a stage, and the version of the grammar that parsed it (ADR 0060, 1).
    query          text        NOT NULL,
    grammar        integer     NOT NULL,
    -- Raised when the query or the environment changes; the counts of an older version do not count toward it.
    version        integer     NOT NULL,
    -- When the version began: an absence is not judged until a whole window has been counted under it.
    version_since  timestamptz NOT NULL,
    -- The only environment whose lines count, or null for every environment.
    environment    text,
    -- What the alert is on (ADR 0012), so it shows on that thing's page and the map.
    block_kind     text        NOT NULL CHECK (block_kind IN ('service', 'host')),
    block_name     text        NOT NULL,
    window_seconds integer     NOT NULL CHECK (window_seconds BETWEEN 60 AND 3600),
    -- 1: alert when more lines than the threshold matched; 2: when fewer did.
    comparison     smallint    NOT NULL CHECK (comparison IN (1, 2)),
    threshold      bigint      NOT NULL CHECK (threshold >= 0),
    -- Veyra.Core.Alerts.AlertSeverity (ADR 0061): 1 advice, 2 warning, 3 critical.
    severity       smallint    NOT NULL CHECK (severity BETWEEN 1 AND 3),
    meaning        text        NOT NULL,
    fix            text        NOT NULL,
    enabled        boolean     NOT NULL,
    created_at     timestamptz NOT NULL,
    created_by     text        NOT NULL,
    updated_at     timestamptz NOT NULL,
    updated_by     text        NOT NULL
);

-- Two rules never share a name, whatever its case.
CREATE UNIQUE INDEX log_rule_name ON alerting.log_rule (lower(name));

-- The channels a rule sends to. A rule with none sends to every channel that wants its level, as the built-in rules
-- do; a rule with some sends only to those.
CREATE TABLE alerting.log_rule_channel (
    rule_id    uuid NOT NULL REFERENCES alerting.log_rule (id) ON DELETE CASCADE,
    channel_id uuid NOT NULL REFERENCES alerting.channel (id) ON DELETE CASCADE,
    PRIMARY KEY (rule_id, channel_id)
);
