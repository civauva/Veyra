-- Display names (ADR 0072): a label people give a thing, such as 'Orders database' for 'sql-prod-01'. It never renames
-- the thing: telemetry, alerts, and history stay under the name. One a thing, for every environment it is seen in.
CREATE TABLE query.display_name (
    -- 'service', 'host', 'database', or 'container'.
    kind          text        NOT NULL,
    -- The thing's name as its telemetry spells it; a database server's engine and server, such as
    -- 'microsoft.sql_server sql-prod-01'.
    name          text        NOT NULL,
    display_name  text        NOT NULL,
    changed_by    text        NOT NULL,
    changed_at    timestamptz NOT NULL,
    PRIMARY KEY (kind, name)
);
