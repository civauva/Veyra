using Veyra.Core.Telemetry;

namespace Veyra.Ingestion.Pipeline;

/// <summary>
/// The limits of a log line or an audit record, as a span has its own (ADR 0014): one sender's huge lines must not fill
/// the queue's memory, the database, or the Logs screen (VEY-247).
/// </summary>
/// <remarks>
/// A line keeps its first <see cref="MaxAttributes"/> attributes, values up to <see cref="MaxValueLength"/>
/// characters, an exception's stack trace up to <see cref="MaxStackTraceLength"/>, and a body up to
/// <see cref="MaxBodyLength"/>. The rows of Veyra's own database reads are not log lines and keep their whole body: a
/// query plan or a deadlock graph is only useful whole, and the template caps those itself.
/// </remarks>
internal static class LogLimits
{
    /// <summary>The most attributes a line keeps.</summary>
    public const int MaxAttributes = 128;

    /// <summary>The longest attribute value kept, in characters.</summary>
    public const int MaxValueLength = 4 * 1024;

    /// <summary>The longest exception stack trace kept, in characters.</summary>
    public const int MaxStackTraceLength = 32 * 1024;

    /// <summary>The longest body kept, in characters.</summary>
    public const int MaxBodyLength = 64 * 1024;

    private const string _stackTrace = "exception.stacktrace";

    /// <summary>Cuts a record to the limits; a record within them is returned as it is, without a copy.</summary>
    /// <param name="record">The record.</param>
    /// <returns>The record within the limits.</returns>
    public static LogRecord Apply(LogRecord record)
    {
        var bodyFits = record.Body.Length <= MaxBodyLength;
        var attributesFit = record.Attributes.Count <= MaxAttributes
            && record.Attributes.All(pair => pair.Value.Length <= Limit(pair.Key));

        if (bodyFits && attributesFit)
        {
            return record;
        }

        var attributes = record.Attributes;

        if (!attributesFit)
        {
            var kept = new Dictionary<string, string>(StringComparer.Ordinal);

            foreach (var (key, value) in record.Attributes)
            {
                if (kept.Count == MaxAttributes)
                {
                    break;
                }

                var limit = Limit(key);
                kept[key] = value.Length > limit ? value[..limit] : value;
            }

            attributes = kept;
        }

        return record with
        {
            Body = bodyFits ? record.Body : record.Body[..MaxBodyLength],
            Attributes = attributes,
        };
    }

    private static int Limit(string key) => key == _stackTrace ? MaxStackTraceLength : MaxValueLength;
}
