-- Ignoring an alert (ADR 0031): a rule on one target, on one part of it or on every part, until a time or until
-- someone undoes it. An ignored line opens no alert; an open one ends as ignored.
CREATE TABLE alerting.alert_ignore (
    id          uuid        PRIMARY KEY,
    rule        text        NOT NULL,
    -- The block as alerts store it: service, host, database, or container, and its name.
    block_kind  text        NOT NULL,
    block_name  text        NOT NULL,
    -- The part, such as a disk or a database; NULL for every part of the block.
    part        text,
    -- When it ends; NULL until someone undoes it.
    until       timestamptz,
    created_at  timestamptz NOT NULL,
    created_by_id    uuid,
    created_by_name  text   NOT NULL
);

-- One ignore per line: ignoring it again replaces its end and its author.
CREATE UNIQUE INDEX alert_ignore_line ON alerting.alert_ignore (rule, block_kind, block_name, (coalesce(part, '')));

-- The ignores of one target, for its screen.
CREATE INDEX alert_ignore_block ON alerting.alert_ignore (block_kind, block_name);

-- 5 = ignored: someone ignored the line and the alert ended without being fixed. Who did is in the event.
ALTER TABLE alerting.alert_event DROP CONSTRAINT alert_event_kind_check;
ALTER TABLE alerting.alert_event ADD CONSTRAINT alert_event_kind_check CHECK (kind BETWEEN 1 AND 5);
ALTER TABLE alerting.alert_event ADD COLUMN by_name text;
