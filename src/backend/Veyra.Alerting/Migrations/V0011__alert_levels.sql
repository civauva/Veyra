-- Alert levels (ADR 0061): Advice = 1, Warning = 2, Critical = 3. The old Caution (1) becomes Warning and the old
-- Warning (2) becomes Critical; then the rules whose levels moved otherwise take their new levels.

ALTER TABLE alerting.alert DROP CONSTRAINT alert_severity_check;
ALTER TABLE alerting.alert DROP CONSTRAINT alert_worst_severity_check;
ALTER TABLE alerting.alert_event DROP CONSTRAINT alert_event_severity_check;
ALTER TABLE alerting.incident DROP CONSTRAINT incident_severity_check;

-- The rename, in one pass per table, so a 1 that becomes 2 is not moved again.
UPDATE alerting.alert
SET severity = CASE severity WHEN 2 THEN 3 WHEN 1 THEN 2 END,
    worst_severity = CASE worst_severity WHEN 2 THEN 3 WHEN 1 THEN 2 END;

UPDATE alerting.alert_event
SET severity = CASE severity WHEN 2 THEN 3 WHEN 1 THEN 2 END;

UPDATE alerting.incident
SET severity = CASE severity WHEN 2 THEN 3 WHEN 1 THEN 2 END;

-- The rules' new levels, on their alerts and on every event of those alerts: the N+1 rule only advises; a long query
-- and a disk filling up start as advice and climb to a warning; deadlocks, a lost agent, and a new issue are
-- warnings at most.
UPDATE alerting.alert_event event
SET severity = CASE
        WHEN alert.rule = 'n-plus-one' THEN 1
        WHEN alert.rule IN ('db-long-query', 'disk-filling') THEN event.severity - 1
        ELSE least(event.severity, 2)
    END
FROM alerting.alert alert
WHERE alert.id = event.alert_id
  AND alert.rule IN ('n-plus-one', 'db-long-query', 'disk-filling', 'db-deadlocks', 'agent-loss', 'new-issue');

UPDATE alerting.alert
SET severity = CASE
        WHEN rule = 'n-plus-one' THEN 1
        WHEN rule IN ('db-long-query', 'disk-filling') THEN severity - 1
        ELSE least(severity, 2)
    END
WHERE rule IN ('n-plus-one', 'db-long-query', 'disk-filling', 'db-deadlocks', 'agent-loss', 'new-issue');

UPDATE alerting.alert
SET worst_severity = greatest(
    alert.severity,
    (SELECT max(event.severity) FROM alerting.alert_event event WHERE event.alert_id = alert.id));

-- Advice is never sent: messages about advice that are still waiting are dropped. Sent ones stay in the history.
DELETE FROM alerting.delivery delivery
USING alerting.alert_event event
WHERE event.id = delivery.event_id
  AND event.severity = 1
  AND delivery.state = 0;

-- Advice joins no incident. Incidents left without a warning or a critical alert go, with their timelines.
DELETE FROM alerting.incident_alert member
USING alerting.alert alert
WHERE alert.id = member.alert_id
  AND alert.worst_severity = 1;

DELETE FROM alerting.incident incident
WHERE NOT EXISTS (SELECT 1 FROM alerting.incident_alert member WHERE member.incident_id = incident.id);

-- The others take the worst level of their alerts.
UPDATE alerting.incident incident
SET severity = (
    SELECT max(alert.worst_severity)
    FROM alerting.incident_alert member
    JOIN alerting.alert alert ON alert.id = member.alert_id
    WHERE member.incident_id = incident.id);

ALTER TABLE alerting.alert
    ADD CONSTRAINT alert_severity_check CHECK (severity BETWEEN 1 AND 3),
    ADD CONSTRAINT alert_worst_severity_check CHECK (worst_severity BETWEEN 1 AND 3);

ALTER TABLE alerting.alert_event ADD CONSTRAINT alert_event_severity_check CHECK (severity BETWEEN 1 AND 3);

ALTER TABLE alerting.incident ADD CONSTRAINT incident_severity_check CHECK (severity BETWEEN 1 AND 3);

COMMENT ON COLUMN alerting.alert.severity IS '1 = Advice, 2 = Warning, 3 = Critical (Veyra.Core.Alerts.AlertSeverity).';
COMMENT ON COLUMN alerting.incident.severity IS 'The worst level of its alerts; only Warning (2) and Critical (3) join.';

-- A channel hears critical alerts, warnings, or both. Advice is never sent, so it has no switch.
ALTER TABLE alerting.channel RENAME COLUMN send_warning TO send_critical;
ALTER TABLE alerting.channel RENAME COLUMN send_caution TO send_warning;
