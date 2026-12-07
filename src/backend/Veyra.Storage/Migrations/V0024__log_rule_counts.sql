-- The lines each alert rule on a log query matched, per minute (ADR 0060, section 5). The log writer matches the
-- rules in memory and adds these counts in the same transaction as the lines' COPY, so a retried batch counts once and
-- a restart loses nothing. Alerting checks every rule from here every 30 seconds and never reads the records. A changed
-- query counts under a new version, so its old counts do not count toward it. The table has the daily partitions of
-- storage.log_record and is dropped with them.
CREATE TABLE storage.log_rule_count_minute (
    minute  timestamptz NOT NULL,
    rule_id uuid        NOT NULL,
    version integer     NOT NULL,
    lines   bigint      NOT NULL
) PARTITION BY RANGE (minute);

CREATE TABLE storage.log_rule_count_minute_default PARTITION OF storage.log_rule_count_minute DEFAULT;

-- One row per rule, version, and minute, which the writer's upsert finds and the check reads by rule and minute.
CREATE UNIQUE INDEX log_rule_count_minute_key ON storage.log_rule_count_minute (rule_id, version, minute);
