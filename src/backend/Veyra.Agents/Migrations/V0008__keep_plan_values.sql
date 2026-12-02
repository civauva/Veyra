-- Whether a SQL Server's agent keeps the parameter values in the plans it sends (VEY-163). Off for every server, so
-- plans leave without the values they were compiled with (VEY-126) until an Admin chooses otherwise.
ALTER TABLE agents.sql_server ADD COLUMN keep_plan_values boolean NOT NULL DEFAULT false;
