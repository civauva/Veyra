# 0031. Ignoring an alert on one line, on one target, or everywhere

Date: 2026-11-27
Status: Accepted

## Context

A built-in rule (ADR 0012) can be switched off in Settings, and then it stops for everything it watches. Nothing
smaller existed. A disk that is meant to be full, a test server that is always slow, or a database that is never
backed up kept its alert open, kept the target amber or red, and kept Needs attention full of things nobody will fix.

The maintainer asked to say, from the line that reports it (VEY-91):

- ignore this line: the rule on this target and its part, such as the disk `/boot` on `web-01`;
- ignore the rule on this target: every part of it, such as every disk of `web-01`;
- ignore the rule in general.

## Decision

### 1. An ignore is a row

`alerting.alert_ignore` holds one row per ignore:

- **Rule.** The rule's name, as stored with every alert.
- **Target.** The block's kind and name, as `AlertSubject` stores them.
- **Part.** The part of the block, such as a disk or a database. `NULL` means every part.
- **Until.** When the ignore ends. `NULL` means until someone undoes it.
- **Who and when.** The person who made it and the time they did.

There is one row per rule, target, and part. Ignoring the same line again replaces its end and its author.

An ignore covers the target in every environment. People name a server, not a server in an environment.

### 2. The rule in general is the rule's switch

Ignoring a rule everywhere is the switch that already exists in Settings (ADR 0017). The menu opens that switch for
Admins rather than adding a second way to do the same thing. Its review, notes, and history stay as they are.

### 3. What an ignore does

All alerts open and close in one place (`AlertTransitions`). It checks the ignores before it opens an alert:

- **A new alert.** An ignored line opens no alert. Nothing is sent, and nothing counts toward the target's health,
  Needs attention, or availability.
- **An open alert.** When an ignore is made, the open alerts it covers end at once.
  - They end as **Ignored**, with an `Ignored` event and its author, not as Resolved.
  - No resolved message is sent, because nothing was fixed.
  - Their incident resolves if they were its last open alerts.
- **The end of an ignore.** When the ignore expires or is undone, the next rule run judges the line again. A problem
  that is still there opens a new alert.

The rule run keeps the ignores in memory. It reads them again at the start of every run and after every change, so
checking a line costs no query. Expired rows are deleted at the start of a run.

### 4. Who and where

- **Who.** Editors and Admins make and undo ignores, as they acknowledge incidents (ADR 0026). Turning a rule off
  everywhere stays with Admins, as every setting does.
- **The API.**
  - `GET /api/v1/alerts/ignores` lists the ignores, for one rule or one target.
  - `POST /api/v1/alerts/ignores` makes one.
  - `DELETE /api/v1/alerts/ignores/{id}` undoes one.
- **The screens.**
  - A bell-off button on every alert line opens the menu: Needs attention on the Overview, the Alerts list, and an
    alert's page. Its durations are 1 hour, 1 day, 1 week, or until undone, which is the default.
  - The rule's page lists what is ignored and has Stop ignoring.
  - A target's screen says which rules are ignored on it.

## Consequences

- People quiet one line without losing the rule for everything else.
- An ignored problem is invisible until the ignore ends. A timed ignore and the list on the rule's page keep that from
  being forgotten.
- A channel that heard an alert open hears nothing when it is ignored.
