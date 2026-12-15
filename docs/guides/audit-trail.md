# The audit trail

The audit trail keeps what an application records about who did what: sign-ins, rights given and taken, records
deleted, signing in as someone else, messages sent by hand. Veyra keeps these records apart from the logs, for a year
by default, unchanged, and readable only by Admins and the people they name as auditors. ADR 0041 records why.

## Why not the Logs screen

The Logs screen is for running the applications: it keeps two weeks, every Viewer reads it, and an Admin can clear
it. An audit record has to outlive the logs, stay out of most people's sight, and survive any clean-up, and someone
has to be able to show that nobody changed it. So Veyra keeps it in its own store:

| | Logs | Audit trail |
| --- | --- | --- |
| Kept | 14 days | 1 year (a setting, at least 90 days) |
| Read by | Everyone signed in | Admins, and people with **Can read the audit trail** |
| Removed by | Retention, the size budget, Clear all telemetry | Only retention, a whole month at a time |
| Changed by | Nobody, but a change leaves no trace | Nobody; the hash chain shows any change |
| Reading it | Not recorded | Recorded in the audit trail itself |

An audit record never shows in the Logs screen.

## Sending audit records

An audit record is an OpenTelemetry log record whose `event.name` starts with `audit.`. No Veyra SDK is needed: any
OpenTelemetry SDK that sends logs over OTLP sends audit records too.

| Attribute | Meaning | Example |
| --- | --- | --- |
| `event.name` | What happened, starting with `audit.` | `audit.role.granted` |
| `enduser.id` | Who did it | `ana.k` |
| `audit.target` | What it was done to | `user marko.p`, `contract 771` |
| `audit.outcome` | `success` or `failure` | `success` |
| The record's text | One sentence a reader understands | `Gave marko.p the Admin role` |

The record's own time, its trace and span, `service.name`, and `deployment.environment.name` are kept too, and so is
every other attribute, as it arrives. Do not put passwords, tokens, or the content of personal records in an audit
record: it is kept for a year and cannot be removed before then.

A record whose own time is more than 5 minutes ahead of Veyra's clock is kept at the time it was chained, with the
time it claimed in the attribute `audit.claimed_time`, so a sender's wrong clock cannot hold a record on top of the
screen. A record keeps at most 128 attributes of up to 4 KB each and a text of up to 64 KB. Browser apps' keys cannot
send audit records: anyone who opens the page has that key.

Suggested names: `audit.signin`, `audit.signout`, `audit.user.created`, `audit.role.granted`, `audit.role.revoked`,
`audit.user.login_as`, `audit.record.deleted`, `audit.export`, and `audit.message.sent`.

### From .NET

With the OpenTelemetry logging exporter set up, as for any log:

```csharp
logger.Log(
    LogLevel.Information,
    new EventId(0, "audit.role.granted"),
    "Gave {audit.target} the {role} role",
    "user marko.p",
    "Admin");
```

`EventId`'s name becomes `event.name`. Add `enduser.id` and `audit.outcome` as attributes, with a logging scope or
the log's state:

```csharp
using (logger.BeginScope(new Dictionary<string, object>
{
    ["enduser.id"] = currentUser.Id,
    ["audit.outcome"] = "success",
}))
{
    logger.Log(LogLevel.Information, new EventId(0, "audit.role.granted"), "Gave {audit.target} the {role} role",
        "user marko.p", "Admin");
}
```

Scopes become attributes when the exporter is set up with `IncludeScopes = true`.

## Reading the audit trail

**Settings → Audit trail**, for Admins and auditors; an auditor's Settings opens on it. The chain's badge and **Check
now** sit beside the title; the filters and the records share one **Records** card. It filters by actor, action,
target, and service in the shared time range; an action ending in `*` matches every action that starts so (`audit.role.*`). A record opens with
every attribute, its hash and the previous record's, and its trace. **Export CSV** gives the records of the filter,
at most 100,000.

An Admin makes someone an auditor under **Users**: open the person and switch on **Can read the audit trail**. An
auditor may have any role; a Viewer who is an auditor reads the telemetry and the audit trail, nothing more.

Every list, record, and export is recorded in the audit trail itself as `veyra.audit.read` or `veyra.audit.export`,
with who read and which filter. Changing the retention is recorded as `veyra.audit.retention`. A save of the
topology catalog, from the map or Settings → Topology, is recorded as `veyra.topology.catalog.saved`, with what it
changed.

## Checking that nothing changed

Each record carries a SHA-256 hash of the previous record's hash and its own content. Every night Veyra recomputes the
chain from its start; the badge on top of the screen says when, how many records, and whether it is intact. An Admin
checks it now with **Check now**. A record whose hash does not match is named, with the records around it.

The chain shows a record that was changed, removed, or inserted after it was chained. Removing the newest records is
caught too: the check compares the last record with the chain's head, which every write moves on. Someone with full access to
the database could rewrite the whole chain; to rule that out too, copy the latest sequence number and its whole hash
(`GET /api/v1/audit/check`, or the record's details) somewhere else each day, such as a ticket or another system's
log. A later chain that does not lead through that hash was rewritten.

When retention drops a month, the last sequence number and hash before the new first record are kept as the chain's
start, so the rest stays checkable.

The nightly check runs even when the hourly upkeep of the month partitions fails, and a month that cannot get its own
partition, because Veyra's clock once jumped ahead and records of it landed in the catch-all partition, stays there
with a warning in Veyra's log instead of stopping the upkeep.
