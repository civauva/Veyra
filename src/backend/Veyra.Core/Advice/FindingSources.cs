namespace Veyra.Core.Advice;

/// <summary>
/// The sources of stored findings (ADR 0067), as <c>alerting.finding.source</c> and the Advice list spell them. Advice
/// alerts and N+1 findings have tables of their own and are not among them.
/// </summary>
public static class FindingSources
{
    /// <summary>
    /// A SQL Server's findings: its server, configuration and security, storage, and indexes (ADR 0020).
    /// </summary>
    public const string SqlServer = "SqlServer";

    /// <summary>A SQL Server's tuning advice over its busiest statements (ADR 0044).</summary>
    public const string Tuning = "Tuning";

    /// <summary>Every source, in the order the Advice list names them.</summary>
    public static readonly IReadOnlyList<string> All = [SqlServer, Tuning];

    /// <summary>Whether a word is one of the sources, exactly as spelled here.</summary>
    /// <param name="source">The word; may be null.</param>
    /// <returns><see langword="true"/> when it is a source.</returns>
    public static bool IsSource(string? source) => source is not null && All.Contains(source, StringComparer.Ordinal);
}
