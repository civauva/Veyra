namespace Veyra.Query.Explore;

/// <summary>The signals Explore shows under one query, each on its own tab (ADR 0058).</summary>
public enum ExploreSignal
{
    /// <summary>Log lines: every term of the query applies.</summary>
    Logs,

    /// <summary>Traces, by their requests: the terms logs and traces share.</summary>
    Traces,

    /// <summary>The metrics browser: the service, host, and environment only.</summary>
    Metrics,
}
