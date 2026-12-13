-- When a person last looked at the Overview (ADR 0081): its timeline of changes starts there, at most a day back.
-- NULL for one who never looked.
ALTER TABLE access.user_account ADD COLUMN overview_seen_at timestamptz;
