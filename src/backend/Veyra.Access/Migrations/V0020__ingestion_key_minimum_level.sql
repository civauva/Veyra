-- A minimum level per ingestion key (ADR 0060 section 7): lines below it are dropped as they arrive, first of all,
-- and counted in the data flow. Veyra.Core.Telemetry.LogSeverity; NULL keeps every level.
ALTER TABLE access.ingestion_key ADD COLUMN min_level smallint;
