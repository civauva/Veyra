using Veyra.Core.Audit;
using Veyra.Core.Telemetry;

namespace Veyra.Ingestion.Pipeline;

/// <summary>
/// Tells an audit record among log records and reads its parts (VEY-100, ADR 0041): its <c>event.name</c> starts with
/// the prefix, and <c>enduser.id</c>, <c>audit.target</c>, and <c>audit.outcome</c> say who, on what, and how it went.
/// </summary>
internal static class AuditRecordMapper
{
    /// <summary>Whether a log record is an audit record.</summary>
    /// <param name="record">The record.</param>
    /// <param name="prefix">The <c>event.name</c> prefix; empty turns the audit trail off.</param>
    /// <returns><see langword="true"/> for an audit record.</returns>
    public static bool IsAudit(LogRecord record, string prefix)
    {
        ArgumentNullException.ThrowIfNull(record);

        return !string.IsNullOrEmpty(prefix)
            && record.Attributes.TryGetValue("event.name", out var name)
            && name.StartsWith(prefix, StringComparison.Ordinal);
    }

    /// <summary>Reads an audit record from a log record.</summary>
    /// <param name="record">The log record; <see cref="IsAudit"/> said it is one.</param>
    /// <returns>The audit record.</returns>
    public static AuditRecord Map(LogRecord record)
    {
        ArgumentNullException.ThrowIfNull(record);

        return new AuditRecord(
            record.Timestamp,
            record.ServiceName,
            record.Environment,
            record.Attributes["event.name"],
            record.Attributes.GetValueOrDefault("enduser.id"),
            record.Attributes.GetValueOrDefault("audit.target"),
            record.Attributes.GetValueOrDefault("audit.outcome"),
            record.Body,
            record.TraceId,
            record.SpanId,
            record.Attributes,
            record.ResourceAttributes);
    }
}
