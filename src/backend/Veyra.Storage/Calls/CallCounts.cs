using Npgsql;
using NpgsqlTypes;
using Veyra.Core.Topology;
using Veyra.Core.Traces;
using Veyra.Storage.Schema;

namespace Veyra.Storage.Calls;

/// <summary>
/// Counts calls per minute when spans are stored (VEY-125, ADR 0043): each client or producer span is a call of its
/// service to the target its standard attributes name, and each server or consumer span a request the service
/// received. The topology reads the counts, never the spans.
/// </summary>
internal static class CallCounts
{
    /// <summary>The partitioned table in the <c>storage</c> schema.</summary>
    public const string Table = "call_minute";

    /// <summary>How long the counts are kept: as long as the spans they came from (ADR 0014).</summary>
    public const int Days = 7;

    /// <summary>The partitioned table of the sample calls per line (ADR 0069), kept as long as the counts.</summary>
    public const string SampleTable = "call_sample";

    /// <summary>
    /// The upper bounds of the latency buckets, in milliseconds; a last bucket holds the slower calls.
    /// </summary>
    public static readonly double[] Bounds = [1, 2, 5, 10, 25, 50, 100, 250, 500, 1000, 2500, 5000, 10000];

    private const string _upsert =
        """
        INSERT INTO storage.call_minute AS total
            (minute, environment, service, target_kind, target, calls, errors, buckets)
        SELECT minute, environment, service, kind, target, calls, errors, string_to_array(buckets, ',')::bigint[]
        FROM unnest($1::timestamptz[], $2::text[], $3::text[], $4::smallint[], $5::text[], $6::bigint[], $7::bigint[],
                    $8::text[]) AS batch(minute, environment, service, kind, target, calls, errors, buckets)
        ON CONFLICT (minute, service, target_kind, target, environment) DO UPDATE SET
            calls = total.calls + excluded.calls,
            errors = total.errors + excluded.errors,
            buckets = ARRAY(SELECT a + b FROM unnest(total.buckets, excluded.buckets) AS pair(a, b))
        """;

    // The slowest call of a minute is replaced only by a slower one, its newest failed call only by a newer one.
    private const string _sampleUpsert =
        """
        INSERT INTO storage.call_sample AS kept
            (minute, environment, service, target_kind, target, sample, start, trace_id, span_id, duration_ms, failed,
             name, summarized, route, status, message)
        SELECT * FROM unnest($1::timestamptz[], $2::text[], $3::text[], $4::smallint[], $5::text[], $6::smallint[],
                             $7::timestamptz[], $8::text[], $9::text[], $10::float8[], $11::boolean[], $12::text[],
                             $13::boolean[], $14::text[], $15::text[], $16::text[])
        ON CONFLICT (service, target_kind, target, environment, minute, sample) DO UPDATE SET
            start = excluded.start, trace_id = excluded.trace_id, span_id = excluded.span_id,
            duration_ms = excluded.duration_ms, failed = excluded.failed, name = excluded.name,
            summarized = excluded.summarized, route = excluded.route, status = excluded.status,
            message = excluded.message
        WHERE (excluded.sample = 0 AND excluded.duration_ms > kept.duration_ms)
           OR (excluded.sample = 1 AND excluded.start > kept.start)
        """;

    private const string _hostUpsert =
        """
        INSERT INTO storage.service_host AS seen (environment, service, host, last_seen)
        SELECT * FROM unnest($1::text[], $2::text[], $3::text[], $4::timestamptz[])
        ON CONFLICT (service, host, environment) DO UPDATE SET last_seen = excluded.last_seen
        WHERE seen.last_seen < excluded.last_seen
        """;

    private static readonly TimeSpan _minute = TimeSpan.FromMinutes(1);

    /// <summary>
    /// What a span calls: another service by <c>peer.service</c>, a database by its system and server, a messaging
    /// destination, or an HTTP host; <see langword="null"/> for a span that is not a call or names no target.
    /// </summary>
    /// <param name="span">The span.</param>
    /// <returns>The target kind and target, or <see langword="null"/>.</returns>
    public static (CallTargetKind Kind, string Target)? Target(Span span)
    {
        ArgumentNullException.ThrowIfNull(span);

        if (span.Kind is not (SpanKind.Client or SpanKind.Producer))
        {
            return null;
        }

        var attributes = span.Attributes;

        if (Value(attributes, "peer.service") is { } peer)
        {
            return (CallTargetKind.Service, peer);
        }

        if (Value(attributes, "db.system.name", "db.system") is { } system)
        {
            var server = Value(attributes, "server.address", "net.peer.name", "db.namespace", "db.name") ?? "";

            return (CallTargetKind.Database, $"{system} {server.ToLowerInvariant()}".TrimEnd());
        }

        if (Value(attributes, "messaging.system") is not null)
        {
            return Value(attributes, "messaging.destination.name", "server.address") is { } destination
                ? (CallTargetKind.Messaging, destination)
                : null;
        }

        if (Value(attributes, "server.address", "net.peer.name", "http.host") is { } host)
        {
            return (CallTargetKind.Http, host.ToLowerInvariant());
        }

        return Value(attributes, "url.full", "http.url") is { } url
            && Uri.TryCreate(url, UriKind.Absolute, out var uri)
            && uri.Host.Length > 0
                ? (CallTargetKind.Http, uri.Host.ToLowerInvariant())
                : null;
    }

    /// <summary>
    /// The 95th percentile of calls in the buckets: the upper bound of the bucket the 95th call falls in.
    /// </summary>
    /// <param name="buckets">The calls per bucket, as many as <see cref="Bounds"/> and one more.</param>
    /// <returns>The milliseconds, or <see langword="null"/> without calls.</returns>
    public static double? Percentile95(IReadOnlyList<long> buckets)
    {
        ArgumentNullException.ThrowIfNull(buckets);

        var total = buckets.Sum();

        if (total == 0)
        {
            return null;
        }

        var rank = (long)Math.Ceiling(total * 0.95);
        long seen = 0;

        for (var index = 0; index < buckets.Count; index++)
        {
            seen += buckets[index];

            if (seen >= rank)
            {
                return Bounds[Math.Min(index, Bounds.Length - 1)];
            }
        }

        return Bounds[^1];
    }

    /// <summary>Adds a batch of spans to the counts, in the transaction that stores them.</summary>
    /// <param name="connection">The connection that wrote the batch, inside its open transaction.</param>
    /// <param name="spans">The spans stored.</param>
    /// <param name="cancellationToken">Cancels the write.</param>
    /// <returns>A task that completes when the counts are added.</returns>
    public static async Task AddAsync(
        NpgsqlConnection connection,
        IReadOnlyList<Span> spans,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(spans);

        await AddHostsAsync(connection, spans, cancellationToken);

        // A fixed key order, so two writers adding to the same minutes never deadlock.
        var rows = spans
            .Select(span => (Span: span, Target: Inbound(span) ?? Target(span)))
            .Where(item => item.Target is not null)
            .GroupBy(item => (
                Minute: TimeBins.Floor(item.Span.Start, _minute),
                item.Span.Environment,
                item.Span.ServiceName,
                item.Target!.Value.Kind,
                item.Target!.Value.Target))
            .OrderBy(group => group.Key.Minute)
            .ThenBy(group => group.Key.ServiceName, StringComparer.Ordinal)
            .ThenBy(group => (int)group.Key.Kind)
            .ThenBy(group => group.Key.Target, StringComparer.Ordinal)
            .ThenBy(group => group.Key.Environment, StringComparer.Ordinal)
            .Select(group => (
                group.Key,
                Calls: (long)group.Count(),
                Errors: (long)group.Count(item => item.Span.Status == SpanStatus.Error),
                Buckets: Buckets(group.Select(item => item.Span.Duration.TotalMilliseconds))))
            .ToList();

        if (rows.Count == 0)
        {
            return;
        }

        await using var command = new NpgsqlCommand(_upsert, connection);
        command.Parameters.AddWithValue(rows.Select(row => row.Key.Minute).ToArray());
        command.Parameters.Add(TextArray(rows.Select(row => row.Key.Environment)));
        command.Parameters.Add(TextArray(rows.Select(row => (string?)row.Key.ServiceName)));
        command.Parameters.AddWithValue(rows.Select(row => (short)row.Key.Kind).ToArray());
        command.Parameters.Add(TextArray(rows.Select(row => (string?)row.Key.Target)));
        command.Parameters.AddWithValue(rows.Select(row => row.Calls).ToArray());
        command.Parameters.AddWithValue(rows.Select(row => row.Errors).ToArray());
        command.Parameters.Add(TextArray(rows.Select(row => (string?)string.Join(',', row.Buckets))));

        await command.ExecuteNonQueryAsync(cancellationToken);
        await AddSamplesAsync(connection, spans, cancellationToken);
    }

    // The sample calls of the batch (ADR 0069): per minute and line, its slowest call and its newest failed call, with
    // the route of the request each ran in when the batch holds that request. The same key order as the counts.
    private static async Task AddSamplesAsync(
        NpgsqlConnection connection,
        IReadOnlyList<Span> spans,
        CancellationToken cancellationToken)
    {
        var routes = spans
            .Where(span => span.Kind is SpanKind.Server or SpanKind.Consumer)
            .GroupBy(span => (span.TraceId, span.ServiceName))
            .ToDictionary(
                group => group.Key,
                group => Value(group.First().Attributes, "http.route") ?? group.First().Name);
        var samples = spans
            .Select(span => (Span: span, Target: Target(span)))
            .Where(item => item.Target is not null)
            .GroupBy(item => (
                Minute: TimeBins.Floor(item.Span.Start, _minute),
                item.Span.Environment,
                item.Span.ServiceName,
                item.Target!.Value.Kind,
                item.Target!.Value.Target))
            .OrderBy(group => group.Key.Minute)
            .ThenBy(group => group.Key.ServiceName, StringComparer.Ordinal)
            .ThenBy(group => (int)group.Key.Kind)
            .ThenBy(group => group.Key.Target, StringComparer.Ordinal)
            .ThenBy(group => group.Key.Environment, StringComparer.Ordinal)
            .SelectMany(group =>
            {
                var slowest = group.MaxBy(item => item.Span.Duration).Span;
                var failed = group
                    .Select(item => item.Span)
                    .Where(span => span.Status == SpanStatus.Error)
                    .MaxBy(span => span.Start);

                return failed is null
                    ? new[] { (group.Key, Sample: (short)0, Span: slowest) }
                    : new[]
                    {
                        (group.Key, Sample: (short)0, Span: slowest),
                        (group.Key, Sample: (short)1, Span: failed),
                    };
            })
            .ToList();

        await using var command = new NpgsqlCommand(_sampleUpsert, connection);
        command.Parameters.AddWithValue(samples.Select(row => row.Key.Minute).ToArray());
        command.Parameters.Add(TextArray(samples.Select(row => row.Key.Environment)));
        command.Parameters.Add(TextArray(samples.Select(row => (string?)row.Key.ServiceName)));
        command.Parameters.AddWithValue(samples.Select(row => (short)row.Key.Kind).ToArray());
        command.Parameters.Add(TextArray(samples.Select(row => (string?)row.Key.Target)));
        command.Parameters.AddWithValue(samples.Select(row => row.Sample).ToArray());
        command.Parameters.AddWithValue(samples.Select(row => row.Span.Start).ToArray());
        command.Parameters.Add(TextArray(samples.Select(row => (string?)row.Span.TraceId)));
        command.Parameters.Add(TextArray(samples.Select(row => (string?)row.Span.SpanId)));
        command.Parameters.AddWithValue(samples.Select(row => row.Span.Duration.TotalMilliseconds).ToArray());
        command.Parameters.AddWithValue(samples.Select(row => row.Span.Status == SpanStatus.Error).ToArray());
        command.Parameters.Add(TextArray(samples.Select(row =>
            (string?)(Value(row.Span.Attributes, "db.query.summary") ?? row.Span.Name))));
        command.Parameters.AddWithValue(
            samples.Select(row => Value(row.Span.Attributes, "db.query.summary") is not null).ToArray());
        command.Parameters.Add(TextArray(samples.Select(row =>
            routes.GetValueOrDefault((row.Span.TraceId, row.Span.ServiceName)))));
        command.Parameters.Add(TextArray(samples.Select(row =>
            Value(row.Span.Attributes, "http.response.status_code", "http.status_code", "error.type"))));
        command.Parameters.Add(TextArray(samples.Select(row => Cut(row.Span.StatusMessage, 300))));

        await command.ExecuteNonQueryAsync(cancellationToken);
    }

    private static string? Cut(string? text, int length) =>
        string.IsNullOrWhiteSpace(text) ? null : text.Length <= length ? text : text[..length];

    // Where each service of the batch ran (ADR 0068): one row per environment, service, and host, at the last minute
    // the batch saw it, in a fixed key order so two writers never deadlock. A row already at that minute is left alone.
    private static async Task AddHostsAsync(
        NpgsqlConnection connection,
        IReadOnlyList<Span> spans,
        CancellationToken cancellationToken)
    {
        var hosts = spans
            .Where(span => !string.IsNullOrWhiteSpace(span.HostName))
            .GroupBy(span => (span.ServiceName, Host: span.HostName!, span.Environment))
            .Select(group => (group.Key, LastSeen: TimeBins.Floor(group.Max(span => span.Start), _minute)))
            .OrderBy(row => row.Key.ServiceName, StringComparer.Ordinal)
            .ThenBy(row => row.Key.Host, StringComparer.Ordinal)
            .ThenBy(row => row.Key.Environment, StringComparer.Ordinal)
            .ToList();

        if (hosts.Count == 0)
        {
            return;
        }

        await using var command = new NpgsqlCommand(_hostUpsert, connection);
        command.Parameters.Add(TextArray(hosts.Select(row => row.Key.Environment)));
        command.Parameters.Add(TextArray(hosts.Select(row => (string?)row.Key.ServiceName)));
        command.Parameters.Add(TextArray(hosts.Select(row => (string?)row.Key.Host)));
        command.Parameters.AddWithValue(hosts.Select(row => row.LastSeen).ToArray());

        await command.ExecuteNonQueryAsync(cancellationToken);
    }

    // A request the service received: its server and consumer spans, with no target.
    private static (CallTargetKind Kind, string Target)? Inbound(Span span) =>
        span.Kind is SpanKind.Server or SpanKind.Consumer ? (CallTargetKind.Inbound, string.Empty) : null;

    private static long[] Buckets(IEnumerable<double> milliseconds)
    {
        var buckets = new long[Bounds.Length + 1];

        foreach (var value in milliseconds)
        {
            var index = Array.FindIndex(Bounds, bound => value <= bound);
            buckets[index < 0 ? Bounds.Length : index]++;
        }

        return buckets;
    }

    private static string? Value(IReadOnlyDictionary<string, string> attributes, params string[] keys)
    {
        foreach (var key in keys)
        {
            if (attributes.TryGetValue(key, out var value) && !string.IsNullOrWhiteSpace(value))
            {
                return value.Trim();
            }
        }

        return null;
    }

    private static NpgsqlParameter TextArray(IEnumerable<string?> values) => new()
    {
        NpgsqlDbType = NpgsqlDbType.Array | NpgsqlDbType.Text,
        Value = values.ToArray(),
    };
}
