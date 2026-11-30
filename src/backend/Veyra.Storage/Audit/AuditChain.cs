using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using Veyra.Core.Audit;

namespace Veyra.Storage.Audit;

/// <summary>
/// The audit trail's hash chain (VEY-100, ADR 0041): each record's hash is SHA-256 of the previous record's hash and
/// its own content, so a record changed, removed, or inserted after it was chained breaks every hash after it.
/// </summary>
/// <remarks>
/// The content is written field by field, each with its length, so two fields can never run into one another; the
/// attributes are sorted by key, as the database's <c>jsonb</c> gives them back in its own order. Times are cut to
/// microseconds, as PostgreSQL keeps them, so a hash computed when writing matches the one recomputed from the table.
/// </remarks>
internal static class AuditChain
{
    /// <summary>The hash before the first record: 64 zeros.</summary>
    public static readonly string Genesis = new('0', 64);

    /// <summary>Computes a record's hash.</summary>
    /// <param name="previous">The previous record's hash, or <see cref="Genesis"/>.</param>
    /// <param name="sequence">The record's number in the chain.</param>
    /// <param name="chainedAt">When it was chained.</param>
    /// <param name="record">The record.</param>
    /// <returns>The hash, as 64 lower-case hexadecimal characters.</returns>
    public static string Hash(string previous, long sequence, DateTimeOffset chainedAt, AuditRecord record)
    {
        ArgumentNullException.ThrowIfNull(previous);
        ArgumentNullException.ThrowIfNull(record);

        var content = new StringBuilder();
        Add(content, previous);
        Add(content, sequence.ToString(CultureInfo.InvariantCulture));
        Add(content, Micros(chainedAt));
        Add(content, Micros(record.Time));
        Add(content, record.ServiceName);
        Add(content, record.Environment);
        Add(content, record.Action);
        Add(content, record.Actor);
        Add(content, record.Target);
        Add(content, record.Outcome);
        Add(content, record.Body);
        Add(content, record.TraceId);
        Add(content, record.SpanId);
        AddMap(content, record.Attributes);
        AddMap(content, record.ResourceAttributes);

        return Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(content.ToString())));
    }

    /// <summary>A time cut to whole microseconds, as PostgreSQL's <c>timestamptz</c> keeps it.</summary>
    /// <param name="time">The time.</param>
    /// <returns>The time, in UTC, without the ticks below a microsecond.</returns>
    public static DateTimeOffset ToMicroseconds(DateTimeOffset time)
    {
        var utc = time.ToUniversalTime();

        return new DateTimeOffset(utc.Ticks - (utc.Ticks % 10), TimeSpan.Zero);
    }

    private static string Micros(DateTimeOffset time) =>
        (ToMicroseconds(time).Ticks / 10).ToString(CultureInfo.InvariantCulture);

    // A missing value is "-", told apart from an empty one, which is "0:".
    private static void Add(StringBuilder content, string? value)
    {
        if (value is null)
        {
            content.Append("-;");

            return;
        }

        content.Append(value.Length.ToString(CultureInfo.InvariantCulture)).Append(':').Append(value).Append(';');
    }

    private static void AddMap(StringBuilder content, IReadOnlyDictionary<string, string> values)
    {
        content.Append(values.Count.ToString(CultureInfo.InvariantCulture)).Append('{');

        foreach (var (key, value) in values.OrderBy(pair => pair.Key, StringComparer.Ordinal))
        {
            Add(content, key);
            Add(content, value);
        }

        content.Append('}');
    }
}
