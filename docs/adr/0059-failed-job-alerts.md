# 0059. A failed job raises an alert on the job

Date: 2026-12-03
Status: Accepted

## Context

Veyra keeps the runs of jobs for 30 days (ADR 0027). There are two kinds:

- **Traced jobs.** A root span with a job name attribute, from an application's own traces.
- **SQL Server Agent jobs.** Read from the job history by Veyra's agent.

A job has its own page, with the areas Now and Runs, and a row in the Inventory (ADR 0058). Both take their state
from the job's open alerts.

While building the job pages (VEY-185), we found that a traced job can fail and nothing alerts:

- **No rule reads the job runs.** Only the SQL Agent rule, `db-agent-job` (ADR 0018), watches jobs. It reads the
  agent's job figures, not the job runs.
- **The job looks healthy.** After a failed run, the job's page said "Nothing needs you", and the Inventory listed the
  job as fine. The page hid that line when its last run failed, which only covered up the gap.
- **The areas were wrong too.** A SQL Agent job's alert lit only Now, never the job's Runs.

The rule ID is stored with every alert and sent in every webhook (ADR 0009). It is hard to change later, so it needs a
decision of its own, as `agent-loss` (ADR 0032) and `uptime-down` (ADR 0049) had.

## Decision

Add a built-in rule, `job-failed`: a caution on a traced job whose latest finished run failed. A later run that
succeeds clears it, and so do 30 days without any run.

### 1. What it reads

- **Its own read.** The rule runs every 30 seconds, so it does not add up every job's runs as the Jobs list does. It
  has a statement of its own, `IJobOutcomes`, that reads two kinds of job:
  - the traced jobs with a failed run that started in the last day, found through a partial index that holds only
    failed runs (`job_run_failed`, migration V0018);
  - the jobs of the rule's open alerts, so an alert can close without a new failure.
- **Each job's newest runs.** For each of those jobs, it reads the newest finished runs through the job's key index.
  It reads as many as the setting in section 5 asks for. A plan test proves both reads. The cost grows with the jobs
  that failed and the open alerts, not with every run of the day.
- **Only traced jobs.** SQL Agent jobs keep `db-agent-job`, so a job never gets two alerts.
- **What a job is.** A job is its service, environment, and name. The replicas of one service that run it are one job.
  The same job in two environments is two jobs, each with its own alert.
- **Which run is the latest.** Runs are ordered by when they ended, their start plus their duration, not by when they
  started:
  - A long run that started first and failed after a shorter, later run succeeded is the latest.
  - Of two replicas' runs that overlap, the one that ended last decides.
  - A run still going on changes nothing.
- **The day.** A run is stored when its root span arrives, at its end. A day covers the nightly jobs.

### 2. When it opens and closes

- **It opens** a caution when the latest finished run failed. When the setting in section 5 asks for more than one,
  the newest runs must all have failed, one after another. This is the same severity as `db-agent-job`: the job's
  work did not happen, but nothing is down.
- **It closes** when a later run succeeds. A job runs on its own schedule, every minute or once a week. A time window
  would close a nightly job's alert before anyone fixed it, or keep a busy job's alert open long after it recovered.
  Only a run that succeeds shows the job works again.
- **It stays open** when a job has no finished run in the window. Nothing has shown that the job works again. This is
  the same rule the metric rules follow for a host that stops sending. An open alert also stays open while the newest
  run still fails, however many failures in a row the setting asks for.
- **It closes when the job is gone.** A job that had no run at all in 30 days, the time its runs are kept
  (ADR 0027), was renamed or removed:
  - Its alert closes and keeps its last measurement. Its words say the job had no run in 30 days, not that it
    succeeded.
  - Its service stops showing the caution, and its incident can close.
  - The same read finds such a job: it checks the job's key once for any run in the 30 days.

### 3. What the alert is about

- **The subject.** The alert's block is the service that runs the job, and its part is the job's name. A SQL Agent
  job's alert is its server's block with the job's name in the same way.
- **The job's page and the Inventory.** They find a job's alerts by its block and part (ADR 0058), and count only the
  job rules' alerts. The Inventory lists jobs from their runs of the last 6 hours. It also lists the job of every open
  job alert, named by the alert's block and part, so a nightly job that failed longer ago stays listed while its alert
  is open.
- **Other rules do not count.** Only the job rules' alerts belong to a job: `job-failed`, `db-agent-job`,
  `db-job-overrun`, and `db-job-late`. Another rule's part that reads like the job's name, such as a route, does not.
- **The job's id.** The alert's details carry the id the Jobs list gives the job. The server works it out from the
  service and the job's name, so the alert opens the job's Runs.
- **Incidents.** When no failing trace says more, an incident with the alert shows the steps of the job's latest
  failed run as its path. It does the same for a SQL Agent job (ADR 0026).
- **The service.** The alert also lights the service that runs the job, as a SQL Agent job's alert lights its
  server.
- **Access and ignoring.** Access (ADR 0047), incident grouping (ADR 0026), and ignoring (ADR 0031) work by the
  service, as they do for its other alerts. People can ignore one job, or every job of the service.

### 4. Areas

The job rules belong to the job's **Runs** area. Now still counts every open alert of the job, as it does for every
kind.

### 5. Settings and words

- **The switch.** `Veyra:Alerting:JobFailed:Enabled` is on by default. It is on the Settings screen, under Alert
  rules, as "Failed jobs", and applies without a restart (ADR 0017).
- **Failures in a row.** `Veyra:Alerting:JobFailed:FailuresInARow` is 1 by default, so every failure alerts. It takes
  1 to 10 and sits beside the switch on the Settings screen. A higher number quiets a job that fails now and then and
  recovers by itself. Only runs that started in the last day count.
- **The words.** The rule's name is "Failed job". Its alert reads "CustomerSync: job Nightly sync failed". Its page,
  `/alerts/rules/job-failed`, says what the alert means and how to fix it. The alert leads to the job's Runs, from a
  day before the alert opened to its end.

## Alternatives considered

- **A new block kind for jobs.** Alerts, access, ignores, incident grouping, notifications, and the topology would all
  need to learn it. The service and its part already name the job.
- **Moving SQL Agent jobs to the new rule.** This would break the stored history and the webhook consumers of
  `db-agent-job`, and the agent already reports those jobs to that rule.
- **Closing after a time without failures.** Rejected for the reason in section 2.
- **Leaving a gone job's alert to be ignored.** The service would keep its caution, and the incident would stay open
  until someone ignored the job. That ignore can be standing, and later it would silence a new job that reuses the
  name. Instead, the rule closes the alert itself, in the read it makes anyway.
- **Reading through the Jobs list's statement.** It adds up every run of the day every 30 seconds, SQL Agent runs
  included. The rule's own read touches only failed runs and the jobs it needs.
- **Ordering runs by when they started.** With replicas or long runs, a run that ended earlier could decide the
  alert. The end is what tells the newest outcome.

## Consequences

- Every evaluation runs one more statement. It reads the day's failed traced runs through their partial index, then
  the newest runs of those jobs and of the open alerts' jobs through their keys.
- Writing a failed run updates one more index.
- A job's page and the Inventory say a failed job needs the person, and its Runs light.
- A run that started more than a day before it ended is not judged.
- A job that is renamed or removed keeps its alert for up to 30 days. Then the alert closes.
- Asking for more than one failure in a row means hearing of a real failure later. With 3, a job that runs every
  hour alerts after three hours, not one.
- Only the day's runs count toward failures in a row. A job that runs fewer times a day than the setting asks for
  never alerts.
- Ignoring follows ADR 0031: an ignore names the rule, the service, and the job, but not the environment. Ignoring a
  job ignores it in every environment.
