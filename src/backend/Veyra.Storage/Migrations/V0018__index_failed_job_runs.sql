-- The failed-job rule (ADR 0059) reads every 30 seconds which jobs failed in the last day. Failed runs are few, so this
-- partial index holds only them, with the job's key, and the rule finds its jobs without reading the day's every run.
-- It is made on the parent, so every day has it: the existing days get it now, and days created from now on get it
-- with their partition.
CREATE INDEX job_run_failed
    ON storage.job_run (started_at) INCLUDE (source, environment, block_kind, block_name, job_name)
    WHERE status = 1;
