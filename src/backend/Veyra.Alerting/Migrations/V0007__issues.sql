-- Issues (VEY-98, ADR 0036): errors grouped by service, exception type, and the function they were caught in, kept
-- per environment as the records arrive. The list reads these tables, never the records, so it costs the same however
-- many errors arrived.
CREATE TABLE alerting.issue (
    id                    bigint      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    -- '' for records that name no environment, so the key below needs no NULL handling.
    environment           text        NOT NULL,
    -- 32 hexadecimal characters: the same for every error of the issue.
    fingerprint           text        NOT NULL,
    service               text        NOT NULL,
    type                  text        NOT NULL,
    function              text,
    -- The message with its values taken out, for the title.
    message               text        NOT NULL,
    first_seen            timestamptz NOT NULL,
    last_seen             timestamptz NOT NULL,
    -- The release (service.version) of the first and the latest error.
    first_version         text,
    last_version          text,
    occurrences           bigint      NOT NULL,
    state                 text        NOT NULL DEFAULT 'open' CHECK (state IN ('open', 'resolved', 'ignored')),
    state_changed_at      timestamptz,
    state_changed_by_id   uuid,
    state_changed_by_name text,
    -- The release that was the latest when the issue was resolved.
    resolved_version      text,
    -- When a resolved issue was seen again, and in which release.
    regressed_at          timestamptz,
    regressed_version     text,
    UNIQUE (environment, fingerprint)
);

-- The list: the issues seen in a window, newest first.
CREATE INDEX issue_last_seen ON alerting.issue (last_seen DESC);

-- How many errors of an issue arrived in each hour, for the count and the trend of a window. Kept 30 days.
CREATE TABLE alerting.issue_hour (
    issue_id bigint      NOT NULL REFERENCES alerting.issue (id) ON DELETE CASCADE,
    hour     timestamptz NOT NULL,
    count    integer     NOT NULL,
    PRIMARY KEY (issue_id, hour)
);

CREATE INDEX issue_hour_hour ON alerting.issue_hour (hour);

-- The users an issue reached (enduser.id), with when each last met it.
CREATE TABLE alerting.issue_user (
    issue_id  bigint      NOT NULL REFERENCES alerting.issue (id) ON DELETE CASCADE,
    user_id   text        NOT NULL,
    last_seen timestamptz NOT NULL,
    PRIMARY KEY (issue_id, user_id)
);

-- The routes it happened on (http.route), with how often.
CREATE TABLE alerting.issue_route (
    issue_id  bigint      NOT NULL REFERENCES alerting.issue (id) ON DELETE CASCADE,
    route     text        NOT NULL,
    count     bigint      NOT NULL,
    last_seen timestamptz NOT NULL,
    PRIMARY KEY (issue_id, route)
);

-- How far the records have been read: the storage ID of the last one.
CREATE TABLE alerting.issue_state (
    id          boolean PRIMARY KEY DEFAULT true CHECK (id),
    last_log_id bigint  NOT NULL
);

INSERT INTO alerting.issue_state (id, last_log_id) VALUES (true, 0);
