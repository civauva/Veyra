namespace Veyra.Ingestion;

/// <summary>
/// Settings of the Ingestion module, bound from the <c>Veyra:Ingestion</c> section.
/// </summary>
public sealed class IngestionOptions
{
    /// <summary>Maximum number of log records buffered before backpressure applies.</summary>
    public int MaxQueueLength { get; set; } = 10_000;

    /// <summary>
    /// The <c>event.name</c> prefix that makes a log record an audit record, kept apart in the audit trail (ADR 0041).
    /// Empty turns the audit trail off: such records stay log records.
    /// </summary>
    public string AuditPrefix { get; set; } = "audit.";

    /// <summary>Maximum number of metric points buffered before backpressure applies.</summary>
    public int MaxMetricQueueLength { get; set; } = 50_000;

    /// <summary>
    /// The most spans waiting to be written. A trace is 5 to 20 spans, so this holds a few seconds of a busy service;
    /// beyond it, senders are told to retry (ADR 0014).
    /// </summary>
    public int MaxSpanQueueLength { get; set; } = 50_000;
}
