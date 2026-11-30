using Microsoft.Extensions.Options;
using Veyra.Core.Audit;

namespace Veyra.Ingestion.Pipeline;

/// <summary>
/// The bounded buffer between the OTLP logs endpoints and the audit trail (ADR 0041), limited to
/// <see cref="IngestionOptions.MaxQueueLength"/> records. When it is full the request is refused and the sender
/// retries, so an audit record is never accepted and then dropped.
/// </summary>
/// <param name="options">The Ingestion settings, for the limit and the prefix.</param>
internal sealed class AuditQueue(IOptionsMonitor<IngestionOptions> options)
    : BoundedBatchQueue<AuditRecord>(() => options.CurrentValue.MaxQueueLength)
{
    /// <summary>The number of audit records accepted but not yet chained.</summary>
    public int QueuedRecords => Queued;

    /// <summary>The <c>event.name</c> prefix that makes a log record an audit record, as set now.</summary>
    public string Prefix => options.CurrentValue.AuditPrefix;
}
