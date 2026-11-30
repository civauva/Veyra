-- "Clear all telemetry" (VEY-59) is kept in the settings history with who ran it and when, as a change of its own
-- kind (7, cleared) to a subject of its own (4, all telemetry).
ALTER TABLE access.setting_change
    DROP CONSTRAINT setting_change_subject_check,
    ADD CONSTRAINT setting_change_subject_check CHECK (subject BETWEEN 1 AND 4),
    DROP CONSTRAINT setting_change_kind_check,
    ADD CONSTRAINT setting_change_kind_check CHECK (kind BETWEEN 1 AND 7);
