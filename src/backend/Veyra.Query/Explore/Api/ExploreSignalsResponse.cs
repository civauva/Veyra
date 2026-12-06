namespace Veyra.Query.Explore.Api;

/// <summary>How each of Explore's signals reads the query (ADR 0058).</summary>
/// <param name="Logs">The log lines.</param>
/// <param name="Traces">The traces.</param>
/// <param name="Metrics">The metrics browser.</param>
public sealed record ExploreSignalsResponse(
    ExploreSignalResponse Logs,
    ExploreSignalResponse Traces,
    ExploreSignalResponse Metrics);
