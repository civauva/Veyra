# 0041. Audit trail

Date: 2026-11-30
Status: Accepted

## Context

### What an audit trail is for

Applications record who did what: a person signed in, an administrator gave someone a role, a record was deleted, a
support agent signed in as a customer, an invoice was sent by hand. VPower is the first application that sends such
events. Three kinds of people read them, each with a question the Logs screen cannot answer:

- **Whoever investigates an incident**, months later: who deleted contract 771, and who gave that person the right to
  delete it?
- **An auditor or a customer's security review**: show that every sign-in as a customer is recorded, that the record
  is complete, and that nobody changed it afterwards.
- **The person responsible for personal data**: who looked at whose data, and for how long is that kept?

### Why the logs do not answer it

Veyra already stores log records, and an audit event is a log record. But the log store is built for operations, and
four of its properties are wrong for an audit trail:

| | Logs (`docs/architecture/ingestion.md`, ADR 0024) | What an audit trail needs |
| --- | --- | --- |
| How long | 14 days by default, for speed and size | A year or more, as contracts and regulations ask |
| Who reads | Every Viewer | Admins and named auditors only; the records name people and customers |
| Who can remove | An Admin clears all telemetry (VEY-59); retention and the size budget drop old days | Nobody, until its retention ends |
| Proof | None: a changed or missing row leaves no trace | A gap or an edit shows |

Raising the log retention would keep every debug line for a year to keep a few thousand audit events, and it would
still leave them readable by every Viewer and removable by any Admin. Filtering them in the Logs screen hides them in
the browser, which this project does not do (rows are filtered on the server), and it still leaves them in the store
that "Clear all telemetry" empties.

Reading who did what is also an act worth recording: a person who browses customers' sign-ins should leave a trace of
that too.

## Decision

Veyra keeps audit records apart from the logs, in an append-only store with its own retention, a hash chain, its own
readers, and its own screen.

### Which records

- A log record whose `event.name` starts with `audit.` is an audit record. The prefix is a setting
  (`Veyra:Ingestion:AuditPrefix`). OpenTelemetry's log `event.name` is used, so applications need no Veyra SDK.
- It goes **only** to the audit store, never to the logs, so the Logs screen, its export, and its Viewers never see
  it.
- The attributes a sender sets, documented in `docs/guides/audit-trail.md`: `enduser.id` (who), `audit.target` (on
  what), `audit.outcome` (`success` or `failure`), and the record's text, trace, and span. Everything else is kept as
  it arrives.

### How they are kept

- **Append-only.** One table, partitioned by month. A trigger refuses every `UPDATE` and `DELETE`, so no code path in
  Veyra, and no Admin, can change or remove a record. Only retention removes records, by dropping whole months.
- **Retention.** One year by default (`Veyra:Storage:AuditRetentionDays`), at least 90 days. A change of it is itself
  an audit record.
- **Never dropped by Veyra.** Audit records are not sampled and not filtered by level. They wait in a queue of their
  own, bounded like the log queue; when it is full, Veyra answers `503` as for any telemetry and the sender's exporter
  retries (`docs/architecture/ingestion.md`). Their writer chains them at once rather than gathering a batch, and on
  a stop it writes what is queued first. Only a crash in the moment between accepting and chaining loses records, as
  for every signal; a sender whose answer was lost may send a record twice, and both are chained.
- **Not cleared.** "Clear all telemetry" leaves the audit store as it is, and says so.

### How a change shows

- **A hash chain.** Each record has a sequence number and a SHA-256 hash of the previous record's hash and its own
  content. Records are chained by one writer at a time, under a database lock, so two Veyra instances never fork the
  chain.
- **Checked every night**, and on demand by an Admin: the chain is recomputed from its start. The screen shows when it
  was last checked, how many records, and the first record that does not match, if any.
- **Retention keeps the chain checkable.** Before a month is dropped, its last sequence number and hash are kept as the
  chain's new start.
- **What it proves, and what not.** The chain shows that records were changed, removed, or inserted after they were
  chained. It cannot stop someone with full access to the database from rewriting the whole chain; for that, the
  daily result (last sequence and hash) can be copied elsewhere, which the guide describes.

### Who reads

- **Admins, and people an Admin marks as auditors.** "Can read the audit trail" is a switch on a person, beside their
  role, not a fourth role: an auditor may be a Viewer, and a role above Admin or beside it would complicate every
  existing check. Viewers and Editors without it do not see the screen, and the API answers `403`.
- **Reading is recorded.** Every list, record, and export request adds an audit record of its own
  (`veyra.audit.read`, `veyra.audit.export`) with who read and with which filter, into the same chain.

### The screen

- `/audit`, in the menu for those who may read it: filter by actor, action (`audit.role.*`), target, application, and
  the shared time range, on the server; newest first, loaded in pages.
- A record opens with every attribute, its hash and the previous one, and its trace.
- Export as CSV, on the server, at most 100,000 records.
- The chain's state on top: when it was checked, and whether it is intact.

## Alternatives considered

- **Longer log retention.** Keeps every debug line for a year, leaves audit records readable by every Viewer and
  removable by "Clear all telemetry".
- **Hiding audit records in the Logs screen.** Rows would be hidden in the browser, not on the server, and the store
  would still be cleared and trimmed with the logs.
- **A signed daily digest only.** Cheaper, but it can only say that a day changed, not which record.
- **An Auditor role.** Roles are ordered (Viewer, Editor, Admin); an auditor is not more or less than an Editor, and a
  new value would have to be excluded from every check that compares roles.
- **An external store** (a write-once bucket, a ledger database). Stronger against a database administrator, but a
  dependency Veyra does not need (ADR 0003); the daily copy of the chain's head covers that case for those who need it.

## Consequences

- An investigation, an auditor, or a customer's review gets one place with the whole record, kept a year, readable by
  few, and checkable.
- Audit records do not show in the Logs screen; the guide says where they are.
- The audit store grows with the applications' audit events; at a few thousand a day it stays under a gigabyte a year.
- Senders set `event.name` and the documented attributes; the guide shows how for .NET.
