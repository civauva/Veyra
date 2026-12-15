-- A browser app's fixed trace rate (ADR 0086): null lets Veyra adjust the rate per action; 0 to 100 fixes it, 0 sending
-- only failed and slow clicks.
ALTER TABLE access.browser_app
    ADD COLUMN trace_rate_percent double precision NULL
        CHECK (trace_rate_percent IS NULL OR (trace_rate_percent >= 0 AND trace_rate_percent <= 100));
