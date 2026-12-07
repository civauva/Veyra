# 0062. An opened log line explains itself and says how often it came

Date: 2026-12-06
Status: Accepted

## Context

A log line opened in Explore (ADR 0058) shows what the record carries: its message, its attributes, and its trace.
It does not say what the error means or what to do about it, although every alert in Veyra does (ADR 0012), and it
does not say whether the line is new or has come every hour for a week. A person reading
`SqlException: Die Transaktion (Prozess-ID 55) … wurde als Deadlockopfer ausgewählt` has to know what a deadlock
victim is, and then find the deadlock that Veyra's agent already captured on the SQL Server (ADR 0020) by hand.

What exists:

- Issues (ADR 0036) group errors and keep their first sighting, release, and regressions. They need an
  `exception.type` attribute; a .NET line whose exception is only in its message text is not an issue.
- Captured deadlocks are stored per server as `sqlserver.deadlock` records with their graph (ADR 0020). The graph
  names the victim's session, and each process's program, host, and statement.
- The word index (ADR 0016) counts the lines holding given words over any window hour by hour without reading them.
- Alert guidance already says what a rule's alert means and the steps that fix it (`RuleGuidance`).

VEY-203 made the opened line one card (the head, the message once, the attributes, the Trace card). This decision adds
the two parts the card lacks: a diagnosis, and the line's history.

## Decision

### 1. One read when a line is opened

`GET /api/v1/logs/line?at=…&id=…` answers one opened line: its diagnosis and its history. The line is found by its
time and its ID, on the time index, under the person's access like every log read; a line the person may not see is
not found. It is read only when a line is opened, never for a list, and the card shows what the line carries while it
is read. A person whose teams hide message bodies (ADR 0047) gets neither part, since both are read from the message.

### 2. The diagnosis: a catalogue of known errors

`Veyra.Query` holds a catalogue of errors Veyra recognises. An entry matches on the exception's type and message, or
on the message text, in English and in German; says what happened, why, and how to fix it; and names what it found
in the text, such as the SQL Server session. The first entries:

| Entry | Recognised by |
| --- | --- |
| SQL Server deadlock victim (1205) | "chosen as the deadlock victim", "als Deadlockopfer ausgewählt" |
| SQL Server lock timeout (1222) | "Lock request time out period exceeded" |
| SQL command timeout | "Execution Timeout Expired" |
| Connection pool exhausted | "obtaining a connection from the pool" |
| Database not reachable | "error occurred while establishing a connection to SQL Server" |
| PostgreSQL deadlock (40P01) | "40P01", "deadlock detected" |
| HTTP client timeout | "HttpClient.Timeout" |

An entry is added with its own test of real messages. The catalogue is server-side so that alerts, issues, and the
weekly digest can use it later.

### 3. The deadlock behind a deadlock victim

When the diagnosis names a SQL Server session, Veyra looks for the deadlock on the SQL Servers it monitors in the
line's environment, ten seconds either side of the line, whose victim is that session. It names the server, the
time, and the other side: its program, host, and statement, and links to the deadlock on the server's Blocking area.
Only a person who may view databases, and sees that server, gets it; its statements are masked for a person whose
teams hide SQL text.

### 4. The history: lines like this one

Lines like this one are the same service's lines that hold the message's fixed parts. The parts are the message with
GUIDs, numbers, long hex, and quoted text taken out, as issues normalise a message (ADR 0036); the three longest are
looked for as phrases, through the word index. The read gives:

- how many came in the 24 hours up to the line's own hour, hour by hour;
- how many came on each of the last 14 days;
- when the first of them came in those days, and the service's version on it (`service.version`), with the version on
  this line;
- the query, in the language of ADR 0024, so each count opens its lines in Explore.

### 5. How the card draws it

The card starts with a band on its level's tint: a picture of the error, the level, service, and time, what happened in
one sentence, the failed step and the exception, and pills for the count in 24 hours and the version since which the
lines came. The message's parts are told apart: its lead in bold, IDs short, the failed step and the exception in their
colours with chevrons between the parts of the chain, and the figures and words that matter marked; its text stays the
message. A deadlock is drawn as its sessions and the resources they held and waited for. The history is a bar per hour,
the line's own in red, and a dot per day with the day they began marked by its version; each bar and dot opens its
lines, and the pointer or the keyboard on one says its count. In Advanced a part of its own draws the request: the
request and its failed spans as bars where they ran, and its records as dots on a line under them, this line ringed;
each bar opens its span. Each part has a small caption with a picture. The history and the request are drawn by two
shared instruments (ADR 0058), `CountSpark` and `SpanStrip`, as wide as their box so their words keep their size on any
screen, with the readout, the keyboard, and a lead from every mark that every instrument has; the deadlock is a picture
of one event, allowed by name. Attribute values are drawn as what they are: an ID as a short chip to copy, a path and a
name in code by their segments, the last one marked.

### 6. Simple and Advanced

Simple shows the band with its pills, then why in one sentence and the first two steps, then the message, folded when
long.
Advanced adds the deadlock's picture, every step, the history, the request, and every attribute.

## Alternatives considered

- **Recognising errors in the browser.** Rejected: the catalogue belongs to the server, where alerts and the digest
  can use it, and the browser stays a reader of the API.
- **A template key on each stored record.** Exact for senders that keep message templates, but it costs the write
  path and a migration, and many senders keep none. The fixed parts through the word index need neither.
- **Naming the line's issue (ADR 0036).** Left for later: the line read would need the issue fingerprint across
  modules, and a .NET line whose exception is only in its message has no issue today.
- **Issues for exceptions found in message text.** Worth doing, and the catalogue is a step towards it; it changes
  ADR 0036's fingerprint, so it is its own decision.

## Consequences

- An opened error line says what it means and how to fix it, like an alert, and names the deadlock on the other side.
- The catalogue is maintained code: each entry has tests of the messages it recognises, in each language it knows.
- The history is as exact as a message's fixed parts: two errors that share all of them count together.
- One more read per opened line: a few counts through the word index and, for a deadlock victim, the servers'
  deadlocks of twenty seconds.
