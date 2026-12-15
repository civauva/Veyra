# 0086. Where the time went: from a click to the screen

Date: 2026-12-15
Status: Accepted

## Context

A call felt slow and the database was blamed; the database turned out not to be that slow. To settle such a question,
a person needs one trace from the moment someone clicks until the screen shows the answer, and the time in it split
into the parts they can act on: the browser, the network and whatever sits between, the backend, the database, and
other calls.

Most of it already exists. A browser app sends its spans to `/browser/v1` (ADR 0038); its fetch instrumentation adds
`traceparent` to calls to its own API, so the API's spans and their database spans join the browser's trace. Three
things are missing:

1. Nothing starts at the click: the browser's span starts when `fetch` is called and ends when the answer arrives, so
   the time before the request and the time spent drawing the answer are not in the trace.
2. Nothing says where the time went: a person reads the waterfall and adds up the bars.
3. A call that is not slow is not there: the browser setup sends only failed calls and calls of two seconds or more.

## Decision

1. **A click is a span.** A browser app wraps a user action in a span that starts on the action and ends at the first
   paint after its answer is handled. It carries `veyra.action` (a short name such as "Save order") and
   `url.template`. The samples and the browser guide give a small helper, `trackAction`, in TypeScript. A trace with
   no such span still splits: the browser's fetch span, or the server's span, is then where it starts.
2. **A span's layer.** A span sent by a browser (`telemetry.sdk.language` is `webjs`) is the **browser**, except a
   fetch span (client, with an HTTP method), which is a call out of it. A database client span (the same keys the
   trace page uses) is the **database**. Any other client or producer span is an **other call**. Server, consumer,
   and internal spans are the **backend**.
3. **The split, from durations only.** A span's own time, the part of it no child covers, belongs to its layer. Its
   children's time is split the same way; when children overlap, their splits are scaled so they add up to the time
   the children cover together, so parallel calls are not counted twice. A fetch span is the exception: its time
   minus its server child's duration is the **network and the path between** (DNS, TLS, proxies, load balancers,
   queues), and its server child is split in its own clock. The browser's and the server's clocks are never compared,
   so a clock difference between them changes nothing. Where the browser exposes resource timing, the network part
   names DNS, connecting, and TLS. The browser's own time is told as before the first call and after it.
4. **On the trace page.** The trace's read carries the split. The page shows it as one stacked bar from the click to
   the paint, one colour per layer, with a sentence that names the largest share. Under it the time is drilled into
   one step at a time: the layers, then what the row picked is made of (a layer's requests or databases, a request's
   targets, a target's spans), down to a span's details. Each step is one list, so no screen holds more than one
   question. Wide screens show the steps side by side with an arrow from each picked row; steps without room fold
   into rails that keep the row picked; a phone shows one step, the steps passed as chips. The path is in the address
   as `drill`, and each step is a step of the history, so Back walks it back.
5. **Per action, read from the newest traces.** A browser app's page has a **Clicks** area: each action with its
   split at p50 and p95. The split is computed when read, from the app's newest 200 click traces in the range, as
   ADR 0035 reads a service's statements from its newest traces; it is not stored, because a trace's spans arrive in
   pieces and from several senders. The p50 split is the average split of the traces around the median duration
   (45th to 55th percentile), the p95 split that of the traces from the 90th to the 99th. Each trace counts with the
   weight its sample rate gives it (a trace kept at 5% stands for twenty). Traces kept because they failed or were
   slow, or caught by a rule, count only when the app has no sampled ones, and the area says so. An action with fewer
   than 20 traces in the range says there are too few for a split.
6. **The catch list.** A browser app has up to 10 active catch rules. A rule says what to catch (an action, a route,
   or everything), whose calls (only the person's own browser, or every visitor), optionally only those slower than a
   threshold or failed, and until when (a number of traces, a time, or both, whichever comes first; at most 24 hours).
   An Editor on Traces creates one from the Clicks area, from an action's row ("Catch the next…"), or from a trace
   ("Catch more like this"). **Trace me** is the rule everything, only me, 30 minutes. A rule for the person's own
   browser comes with a link to the app carrying a one-time catch code; the helper keeps the code in that tab's
   session storage and takes it out of the address. Veyra stores only the code's hash, and serves only the hash.
   A rule ends by itself and keeps what it caught; each rule records who made it.
7. **The rate adjusts itself.** Beyond failed and slow calls, which are always kept, Veyra aims for about **30 traces
   per action per hour**, within the app's limit (ADR 0038). It estimates each action's clicks from the traces it
   receives (a trace kept at rate r stands for 1/r clicks) and works out a rate per action, between 0.1% and 100%;
   an action it has not seen is caught at 10%. An Admin can set a fixed rate per app, 0% included, on Settings.
   Every kept trace carries `veyra.sample.reason` (`problem`, `rate`, or `catch`), `veyra.sample.rate`, and for a
   catch `veyra.catch`.
8. **How browsers learn the rules and rates.** `GET /browser/v1/config`, with the app's send-only key and its allowed
   sites, answers the app's rates per action, its default rate, and its active rules (with only the hash of a
   personal rule's code). It is cached in memory for 15 seconds and the helper reads it once a minute. Counts of
   caught traces and the click estimates are kept in memory and written every 10 seconds; after a restart the
   estimates start again, so for a few minutes actions are caught at 10%.
9. **The backend's part.** A kept browser call sends `traceparent` with its sampled flag set, so a service using the
   standard parent-based sampler keeps its spans and their database spans. The guide says so.

## Consequences

- One question, "where did the time go", has one answer on the trace page and per action, in the person's terms.
- The split needs no new storage: it is computed from spans already stored, for one trace or for at most 200.
- The browser sends more than problems: about 30 traces per action per hour, plus what rules catch, all within the
  app's limits. An Admin can set 0% to go back to problems only.
- `veyra.action`, `veyra.sample.*`, and `veyra.catch` are attributes, not an SDK: an app that sets none of them still
  gets the split of every trace it sends, as its fetch and server spans allow.
- Rules and rates live in memory between writes; a restart loses up to 10 seconds of counts.

## Alternatives considered

- **Store each trace's split.** Spans arrive in pieces, minutes apart and from several senders; a stored split would
  need a sweep to finish it and could still be wrong. Reading at most 200 traces is fast enough.
- **Compare the browser's and the server's clocks to place server spans on the browser's line.** Browser clocks are
  often seconds off; durations are not.
- **One fixed sample rate.** A rate that suits a busy action misses a rare one, and the person cannot tell which rate
  is enough. Aiming at a number per action answers both.
- **Trace me for the whole app.** It would trace every visitor at once, cost the production servers, and bury the
  person's own click among everyone's.
