# Changelog

Every release of Veyra, newest first. The app shows these notes behind its version, and offers to reload when a newer
version is running. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the versions
follow [Semantic Versioning](https://semver.org/): each release has a heading `## [version] - date`, an optional
sentence, and its changes under Added, Changed, Fixed, or Removed, one line a change. See
`docs/guides/releasing.md`.

## [Unreleased]

## [0.5.4] - 2026-11-29

The low-memory alert waits for memory to stay low and shows what Veyra saw, an agent restart raises no false
alerts, and the Indexes tab fills on servers with table-valued functions.

### Added

- A low-memory alert shows what Veyra saw over the last day: the free memory and its lowest, how often and how long
  the machine signalled, the memory SQL Server holds and aims for, and its max server memory, with a value to set and
  the statements that set it when SQL Server may take the whole machine.

### Fixed

- When a database server's agent restarts, such as after Update on its integration page, Veyra no longer counts the
  server's totals as new: no false deadlock alert, and no spike in its waits, I/O, or operations.
- The machine low on memory alert opens only when the signal lasts 5 minutes in a row, so a moment that passes by
  itself no longer opens and resolves a warning every few minutes. Settings changes the minutes under Held for.
- SQL Server template 0.3.1: the Indexes tab fills on a server with a table-valued function in a database. The
  indexes read failed there without a word; it now skips those functions, and any error it meets shows under the
  server's checks.

## [0.5.3] - 2026-11-29

Ignore an alert where it does not matter, let Veyra watch its own agents, and see the new brand. SQL Server is read
far more lightly, and its deadlocks and waits are counted right.

### Added

- Ignore an alert from its bell-off button on Needs attention, the Alerts list, or the alert's page. You can ignore
  just this line (such as one disk), the rule on the whole server or service, or, as an Admin, turn the rule off
  everywhere. It lasts an hour, a day, a week, or until you undo it.
- While a line is ignored it opens no alert, sends nothing, and leaves the health of its target alone. An alert that
  was open ends as Ignored, with who ignored it.
- A rule's page lists what is ignored with Stop ignoring, and a server's or service's screen does too in the Advanced
  view.
- Veyra watches its agents, so you do not have to: when the agent on a host refuses or drops telemetry, an alert on
  that host says so, shows what the agent wrote, and says how to fix it.
- A log's attributes read in plain words, such as Function and Source file instead of `code.function.name`; the key
  is under the name in the Advanced view.

### Changed

- Veyra wears its new brand. The signal ribbon and the rounded "Veyra" lockup appear in the sidebar of every look, and
  the ribbon alone when the sidebar is narrow.
- The sign-in card shows the lockup and the tagline "See Everything. Fix Faster."
- The app has a new icon and favicon, and can be installed with it.
- The Console look takes the brand's colours: navy and ink with cyan in the dark theme, and Light with blue in the
  light theme.
- Agents send only their own warnings and errors, not their routine lines such as "Memory usage after GC.".
- The Simple view of Logs leaves out the agents' own lines; the Advanced view shows them.
- An agent no longer counts as a service with an error rate.
- An alert's and an incident's title is two lines: what it is about, its kind dimmed and its name strong, and below it
  in bold what happened, such as "SQL Server PC-DRAZAN-2023" over "The machine has memory again".
- Resolved reads as good news: green with a tick, at the end of the title's second line. An open alert or incident
  keeps its severity's colour there.
- The SQL Server agent reads a busy server far more lightly (template 0.3.0): each statement's statistics look up
  text and database only for the busiest 100, deadlocks and events are one read that reads only what is new, and the
  live view is read every 30 seconds by default instead of every 10.
- Every read of the SQL Server agent gives way to the server's own work: it takes no shared locks, waits at most five
  seconds for a lock, and is the one SQL Server ends in a deadlock. A read still running at its timeout is ended.
- A statement's text arrives once, apart from its figures, so a statement whose values change no longer makes new
  series.

### Fixed

- In the Console look, a SQL Server tab the monitoring login may not read says so, with the statements that grant
  what it lacks, instead of saying all is well.
- On a phone, Simple and Advanced sits at the end of the trail's row instead of on a row of its own.
- The Veyra agent's own logins no longer count as failed logins, so an agent that restarts raises no Failed logins
  alert. The agent marks them from SQL Server template 0.2.1 on; Update a server on its integration page. The same
  error from any other login still counts.
- A blocking episode on a server whose live view is read every minute no longer breaks into one episode per read.
- The Indexes tab of a SQL Server with databases of its own now fills: the agent's indexes read failed there. It
  also fills when a database has a collation other than the server's.
- One deadlock opens a deadlock alert of one deadlock, not four: deadlocks are counted from how much the server's
  total rose, not from its rate. The seconds each wait type waited, on a SQL Server's Overview and Server tabs, are
  counted the same way and no longer run slightly high.

## [0.5.2] - 2026-11-27

The Simple view is short on every screen, and every screen draws what it is about.

### Changed

- The Simple view is short on every screen: a name and its state, a few figures, one chart, and what needs you with
  how to fix it. An alert shows its state, how long, its chart, and its fix; the rest is in the Advanced view.
- An incident and a job have Simple and Advanced views too.
- A database server's screen opens with its card: a picture lit in its state, its name, and its facts with icons;
  its figures and cards carry icons, and each card opens its tab from a chevron.
- Every detail screen shows a drawing of what it is about beside its title, lit in its state: a host, a service, a
  job, a trace, an incident, an alert, and an integration.

### Fixed

- An alert's trail and its affected blocks name a database server as people say it, not by its engine's code name.
- An alert whose logs are empty no longer shows a stray 0 under them.
- A yes-or-no rule shows one condition, not a caution and a warning level that say the same.

## [0.5.1] - 2026-11-27

Alerts that only check whether something is true say what they found, and How to fix reads clearly.

### Fixed

- A yes-or-no alert, such as SQL Server Agent stopped, says what it found in its own words, Stopped or Running, and
  shows when it began and when it was back instead of a peak and a threshold of "yes".
- The steps of How to fix are numbered beside their sentences, with each script under its sentence and apart from the
  next step, on every screen that shows them.

## [0.5.0] - 2026-11-27

Everything you see leads somewhere: details behind every tile, a fix behind every warning, and a lens for how much
each screen shows.

### Added

- Every figure, chart, row, and status pill with more behind it opens it: the resource lists, a SQL Server's tabs,
  Incidents, Traces, Metrics, and Alerts.
- Every warning leads to what it means and how to fix it: an alert opens at its fix, and a warning without an alert,
  such as a late backup, opens its rule's page with the steps and the open alerts.
- Links to a fix, or to a part of a screen, scroll to it and pulse its border, so you see where the click took you.
- Hovering a chart shows the moment under the pointer with each line's or bar's value; the arrow keys do the same.
- Add a server, watch a host, or connect a service from the lists that show them, for Admins.

### Changed

- Simple and Advanced is a lens in the top bar that says what each view shows, and every monitoring screen follows
  it: Simple keeps to what needs you, Advanced adds the plumbing, the extra columns, and the counters.
- The Alerts page puts its figures and the alerts per day in one compact band.
- Trails follow the menu: a host, a service, or a database server sits under its list, and a server's tab ends its
  trail.

### Fixed

- Monitoring settings on a database server's screen opens the database section of Settings.

## [0.4.1] - 2026-11-27

The Console look and its Overview, incidents, job runs, the SQL Server wizard, and release notes in the app.

### Added

- Console, a dense operations look, is the default; each person can pick Console or Forecast.
- The Overview: figures against the period before, what needs attention, request activity, telemetry arriving, the
  applications, hosts, databases, and jobs worst first, host resources, and the collectors.
- Tiles open their details: every figure, chart, and row of the Overview, and the figures on Alerts, Jobs, and a
  SQL Server's overview.
- One time range in the top bar for every screen, live updates, and a search across logs, traces, and resources.
- Incidents: alerts grouped by the blocks they touch, acknowledged by Editors, with runbook links and their context.
- Jobs and pipelines: runs recognised from traces and from SQL Server Agent, with their steps, kept 30 days.
- A SQL Server's overview, blocking chains, backup history against the policy, and storage growth.
- The SQL Server wizard: modules and intervals per server, a connection probe through the agent, and versioned
  templates.
- The log query language, saved views per person, levels, the host, and export from the server.
- The version in the sidebar opens these release notes, and a notice offers to reload when a newer version runs.

### Changed

- Every filter, sort, and count of every screen is worked out on the server.
- The Overview fills a large screen, and its lists show as many rows as fit.
- The open screen is marked in the sidebar by a band that runs to a lit edge.

### Fixed

- Collector health shows an online agent in green; it showed every state but a few words in red.
- Charts fill their tiles, and their labels and legends stay inside them.
- A database that shrank shows its growth as a negative size instead of raw bytes.
- The status lights in the sidebar's foot no longer touch their words.

## [0.2.1] - 2026-11-17

The first tagged release: logs, metrics, and traces over OTLP, alerts and notifications, SQL Server and host
monitoring through managed agents, and sign-in with roles.
