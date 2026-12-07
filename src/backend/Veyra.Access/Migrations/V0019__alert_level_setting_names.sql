-- Alert levels (ADR 0061): the saved thresholds of the alert rules take the names of the new levels. The history in
-- access.setting_change keeps the names it was written with.

-- The rules whose levels moved otherwise first. A disk filling up and a long query start as advice and climb to a
-- warning, so their old caution is now their advice and their old warning stays a warning.
UPDATE access.setting
SET name = 'Veyra:Alerting:DiskFilling:AdviceDays'
WHERE name = 'Veyra:Alerting:DiskFilling:CautionDays';

UPDATE access.setting
SET name = 'Veyra:Alerting:DatabaseLongQuery:AdviceMinutes'
WHERE name = 'Veyra:Alerting:DatabaseLongQuery:CautionMinutes';

-- Deadlocks are a warning at most: the old caution's count is the warning's, and the old warning's count goes.
DELETE FROM access.setting
WHERE name = 'Veyra:Alerting:DatabaseDeadlocks:WarningDeadlocks';

UPDATE access.setting
SET name = 'Veyra:Alerting:DatabaseDeadlocks:WarningDeadlocks'
WHERE name = 'Veyra:Alerting:DatabaseDeadlocks:CautionDeadlocks';

-- Every other rule: the old Warning names become Critical first, so the Caution names can become Warning after.
UPDATE access.setting
SET name = regexp_replace(name, ':Warning([A-Za-z]*)$', ':Critical\1')
WHERE (name ~ '^Veyra:Alerting:[A-Za-z]+:Warning[A-Za-z]+$'
        AND split_part(name, ':', 3) IN (
            'ErrorRate', 'Latency', 'DiskSpace', 'ContainerRestarts', 'ContainerMemory', 'DatabaseBlocking',
            'DatabaseBackupAge', 'CertificateExpiry', 'DatabaseConnections', 'DatabaseWraparound'))
   OR name ~ '^Veyra:Alerting:Catalog:[^:]+:Warning$';

UPDATE access.setting
SET name = regexp_replace(name, ':Caution([A-Za-z]*)$', ':Warning\1')
WHERE name ~ '^Veyra:Alerting:[A-Za-z]+:Caution[A-Za-z]+$'
   OR name ~ '^Veyra:Alerting:Catalog:[^:]+:Caution$';

-- A saved level must still sit inside the new one's default, or the settings would not start. A certificate's old
-- caution, now its warning, could be up to 90 days, past the advice's default of 30; a disk's old warning could be
-- under a day, below the new critical level's default of 1.
INSERT INTO access.setting (name, value, secret, changed_at)
SELECT 'Veyra:Alerting:CertificateExpiry:AdviceDays', value, false, now()
FROM access.setting
WHERE name = 'Veyra:Alerting:CertificateExpiry:WarningDays'
  AND value ~ '^[0-9]+$'
  AND value::integer > 30
ON CONFLICT (name) DO NOTHING;

INSERT INTO access.setting (name, value, secret, changed_at)
SELECT 'Veyra:Alerting:DiskFilling:CriticalDays', value, false, now()
FROM access.setting
WHERE name = 'Veyra:Alerting:DiskFilling:WarningDays'
  AND value ~ '^[0-9]*\.?[0-9]+$'
  AND value::numeric < 1
ON CONFLICT (name) DO NOTHING;
