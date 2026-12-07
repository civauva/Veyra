# 0063. Veyra chooses the indexed properties from the queries people run

Date: 2026-12-06
Status: Accepted; supersedes "An Admin chooses" in section 4 of
[0060](0060-log-queries-to-replace-seq.md#4-indexed-properties) and the shape of its text index

## Context

ADR 0060 lets an Admin index up to 10 log attributes on Settings → Logs, so that comparisons, wildcards, and `!=` on
them are found through an index instead of being checked record by record. A query that would check too many records
is refused, and its hint says "Ask an Admin to index the property `Elapsed`".

That leaves the work with the wrong person:

- **The person searching** meets the refusal, but cannot fix it, and may not know an Admin.
- **The Admin** must guess which attributes matter, from refusals they never see, and must remember to remove those no
  one uses any more. Each indexed property costs every write (ADR 0060 measured 5 to 10% each on the table), so a
  stale choice is paid for on every line.
- **Seq**, which teams are leaving, needs no such choice. People expect the tool to notice what they search.

Veyra already sees everything the choice needs: the planner knows, for every query, which property terms would use an
index, how many records checking them costs, and which queries it refused. The choice can follow from that, with the
Admin keeping the last word.

The text index of ADR 0060, `((attributes ->> 'X') text_pattern_ops, timestamp)`, also proved wrong while building
it: a value longer than about 2,700 bytes, such as a stack trace, does not fit a btree entry and fails the write of its
whole batch.

## Decision

Veyra indexes the properties that queries ask for, within a budget, and drops those no longer asked for. An Admin can
pin a property so it is always indexed, or forbid one so it never is. Settings → Logs becomes a read-out of the choice
and its reasons.

### 1. Demand: what queries ask of each property

- **A use.** A property term counts as a use when an index on the property would serve it: a comparison, or a wildcard
  that does not start with one (`Tenant:ac*`). Equality, `in`, and `has:` do not count; the attributes' own index
  already finds them. `!=` and `*cme` do not count either; an index would have to be read whole for them.
- **Recorded by the planner,** for every query it measures, whether the property is indexed on the range or not, so
  an indexed property that is used stays used. A refusal is recorded as such.
- **The kind** comes from the use: a comparison with a number is a number use; anything else is a text use. A name
  is chosen once, as the kind with more uses in the window.
- **In memory first.** The Query module reports uses through an interface in Core. Storage adds them up in memory,
  deduplicates the same query within a minute (paging and the count beside a list are one search), and writes them
  once a minute to `storage.log_property_use`, one row per day, name, and kind: queries, refusals, and records checked.
  Nothing is written on the request path.
- **Kept 30 days,** which is as far back as the choice looks.

### 2. The choice

Once an hour, Veyra compares the demand with what is indexed:

- **Qualifies:** a property used on at least 2 of the last 7 days, or refused at least 3 times in one day. The second
  rule lets a team that has just moved from Seq get its index the same hour, not two days later.
- **Ranked** by the days it was used in the last 7, then by its queries.
- **Added** while the budget has room, the best-ranked first.
- **Replaced** when the budget is full only if the candidate has at least as many days and twice the queries of the
  weakest automatic property, so two near-equal properties do not swap back and forth. At most one replacement a day.
- **Dropped** when not used for 30 days.
- **Each change** is written with its time and reason, such as "Searched with `>` on 5 of the last 7 days", and logged.
  Building and dropping the indexes stay as ADR 0060 says: in the background, newest day first.

### 3. The budget

- **`Storage.IndexedLogProperties`**, on the Settings screen (ADR 0017): how many properties may be indexed, 5 by
  default, at most 10. Pinned properties count first; automatic ones fill the rest.
- **0** turns the automatic choice off; only pinned properties are indexed.
- Lowering it drops the weakest automatic properties at the next hour.

### 4. Pin and forbid

Admins keep the last word:

- **Pin** a property, with its kind: always indexed, never dropped, counted in the budget. A property in use can be
  pinned from its row.
- **Forbid** a property: never chosen. For an attribute that holds personal data, or one whose index would not pay.
- Both are audited, as adding and removing were under ADR 0060.

### 5. Settings → Logs is a read-out

- **Simple:** each indexed property, how it was chosen (automatically or pinned), its days indexed, and the budget.
- **Advanced** adds the reason and its figures (days used, queries, refusals, records checked), the candidates next in
  line, the forbidden properties, and the size of each property's indexes.
- **Admins** pin, unpin, forbid, and allow from the rows. Others only read.

### 6. Hints say what Veyra will do

A refused query's hint about a property now says where it stands, instead of asking for an Admin:

| State | Hint |
| --- | --- |
| Indexed on some days | "`Elapsed` is being indexed, newest day first: 3 of 14 days are ready." |
| Indexed as the other kind | "`Elapsed` is indexed as text, so a comparison with a number is checked line by line." |
| Qualified, budget full | "`Elapsed` is next in line to be indexed. An Admin can pin it on Settings → Logs." |
| Not yet qualified | "Veyra indexes a property searched like this on 2 days; `Elapsed` has been on 1." |
| Forbidden | "An Admin keeps `Elapsed` from being indexed." |
| Budget 0 | "Automatic indexing is off. An Admin can pin `Elapsed` on Settings → Logs." |

The range hint stays as it was: the longest range that fits, and its button narrows to it.

### 7. The text index holds the start of a value

A text property's index is `((substr(attributes ->> 'X', 1, 200) COLLATE "C"), timestamp)`. A query finds the start
of the value through it and checks the whole value after, so a long value is still found exactly and never fails a
write. The "C" collation serves prefixes as `text_pattern_ops` does, and also comparisons by characters, as the
in-memory matcher compares.

## Alternatives considered

- **Keep the Admin's choice only (ADR 0060).** The person who meets the refusal cannot act on it, and stale choices
  cost every write. Kept as pin and forbid.
- **Index every queried property at once, with no budget.** Each index costs every write, so a burst of exploratory
  queries would slow ingestion for everyone. The budget bounds the write cost; the qualifying rules ignore one-offs.
- **Rank by records checked.** It measures what an index saves, but once a property is indexed it checks nothing, so
  an indexed property would look unused and be dropped. Days and queries count use whether or not it is indexed;
  records checked is shown as a figure.
- **Use PostgreSQL's statistics (`pg_stat_statements`) to find slow queries.** It needs an extension and a library
  loaded at start, which the stock image does not do, and it sees SQL, not the properties a person asked for.
- **Partial indexes that hold only records with the property.** Cheaper for rare attributes, but PostgreSQL proves
  the partial predicate from a query only in narrow cases, so the planner could not count on the index being used.
  The measured cost can reopen this.
- **Decide on every query.** A choice per query would build and drop indexes in bursts. Once an hour, with
  hysteresis, is fast enough for a team and steady for the disk.

## Consequences

- **A refused query fixes itself:** asked again on another day, or three times in one, its property is indexed within
  the hour, newest day first, and the hint says so.
- **Admins do nothing by default,** and can still pin or forbid. No release ships the manual-only choice of ADR 0060.
- **The write cost is bounded** by the budget, as before by the limit of 10. The default of 5 keeps the measured cost
  near a third of the table's write time; the benchmark keeps measuring it.
- **More to store:** one small row per day, property, and kind for 30 days.
- **A property can be dropped** after 30 days unused. A query on it then runs checked, or is refused with a hint until
  it qualifies again.
- **The planner reports every measured query,** in memory and without waiting, so planning stays within its 5 ms.
- **The work is part of VEY-195,** with ADR 0060 sections 1 to 4.
