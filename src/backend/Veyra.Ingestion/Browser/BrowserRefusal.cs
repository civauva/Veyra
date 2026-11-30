namespace Veyra.Ingestion.Browser;

/// <summary>What <see cref="BrowserMetricAccumulator"/> refused of a request (ADR 0042).</summary>
/// <param name="Points">How many points were refused.</param>
/// <param name="Reason">Why, for OTLP partial success; null when nothing was refused.</param>
internal sealed record BrowserRefusal(int Points, string? Reason);
