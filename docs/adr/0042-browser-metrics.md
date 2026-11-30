# 0042. Browser metrics: deltas added up into one series per page, and Web Vitals per page

Date: 2026-11-30
Status: Accepted

## Context

Browser apps send Core Web Vitals as histograms (ADR 0038). Veyra stores a histogram series as one cumulative stream
and reads its percentiles from how the last distribution of each bucket grew (ADR 0010). That holds for a server,
which is one stream per series. It does not hold for a browser app:

- **Every page load is a stream of its own.** The OpenTelemetry web SDK starts its cumulative histograms when the page
  opens. Thousands of visitors send into the same series, the same app, page, and metric, each with its own start, so
  the series jumps between unrelated totals and its percentiles are wrong.
- **One series per visitor is no way out.** A visitor has no stable identity, and Veyra must not store one (ADR 0038);
  a series per page load would grow without end.
- **Delta histograms are refused today.** Storage keeps the last histogram of a bucket, which adds nothing up.

The OpenTelemetry Collector meets the same problem with its `deltatocumulative` processor: senders send deltas, and
one place adds them up into a single cumulative stream.

## Decision

Browser apps send their metrics with **delta temporality**. The browser endpoint adds each delta histogram into **one
cumulative series per app, metric, and page**, in memory, and passes that series on to the pipeline as if one server
sent it. Storage and reading stay as they are. The service screen shows the Web Vitals per page from those series.

### Adding up

- After the filter of ADR 0038, every point of a **delta histogram** from a browser is added to a running histogram
  kept for its series: the app's resource after the filter, the metric's name and unit, the point's attributes, and
  its bucket bounds. The point is replaced by the running total, with the running histogram's start, as a cumulative
  point.
- The running totals start when Veyra starts. After a restart they start again with a new start time, which the
  reading treats as a restart of the series (ADR 0010), so nothing is counted twice.
- At most 10,000 running histograms are kept. Points of new series beyond that are refused and reported to the
  browser as OTLP partial success, as the series limit does for servers.
- **Cumulative histograms and cumulative sums from browsers are refused**, with a partial success that says to send
  deltas: they cannot be added up correctly. Gauges and delta sums pass as they are; storage already adds up delta sums.

### Web Vitals per page

- `GET /api/v1/metrics/services/{service}/web-vitals` reads `web_vitals.lcp`, `web_vitals.inp`, `web_vitals.cls`, and
  `web_vitals.ttfb` of a service in the time range and environment, and answers the 75th percentile of each, as Google
  rates a site, for the whole app and per page.
- A page is the point's `url.template`, else its `url.path`. The answer lists the 50 pages with the most page loads,
  most first.
- Each figure is rated by Google's thresholds: good, needs improvement, or poor. LCP 2.5 s and 4 s, INP 200 ms and
  500 ms, CLS 0.1 and 0.25, TTFB 800 ms and 1.8 s.
- The service screen shows the four figures for the whole app in Simple, and the pages in Advanced.

## Alternatives considered

- **Add up delta histograms in storage.** It is the general answer, but storage, its rollups, and every read would
  change for every sender, while only browsers need it today. The adding up can move into storage later without
  changing what browsers send.
- **Cumulative from browsers, told apart by their start time.** Each page load would need its own state until it ends,
  which Veyra cannot know; memory would grow with visits.
- **Web Vitals as log records, percentiles over the records.** Every page load would write four records, and a month's
  percentile would scan millions of rows instead of reading a histogram.

## Consequences

- Web Vitals and any other browser histogram are correct however many visitors send them.
- A restart of Veyra starts the running totals again; percentiles over a range that spans it stay correct, since the
  reading treats it as a restart.
- A browser app must set its metric exporter to delta temporality. The browser guides show it; an app that does not
  learns it from the partial success.
- A page given by `url.path` with IDs in it makes many series; the limit bounds them, and the guides say to send the
  route as `url.template`.
