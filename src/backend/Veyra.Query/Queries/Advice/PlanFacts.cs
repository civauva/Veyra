namespace Veyra.Query.Queries.Advice;

/// <summary>
/// What the advisor's rules need from a statement's plan (ADR 0044), read by <see cref="PlanFactsReader"/>.
/// </summary>
/// <param name="Lookups">Key and RID lookups: the table, the index sought before, and the columns fetched.</param>
/// <param name="Scans">Scans of large tables that keep few rows, with the predicate's columns.</param>
/// <param name="Unseekable">Conditions that keep a column from being sought: a function around it, or a leading
/// wildcard.</param>
/// <param name="Functions">Scalar user-defined functions the plan calls, by name.</param>
/// <param name="Sorts">Sorts that cost at least a quarter of the plan.</param>
/// <param name="NoStatistics">Columns the optimizer had no statistics for.</param>
/// <param name="Missing">The plan's missing indexes.</param>
/// <param name="OptimizerTimeout">Whether the optimizer stopped looking for a better plan.</param>
/// <param name="MemoryGrant">Whether the plan warns about its memory grant.</param>
internal sealed record PlanFacts(
    IReadOnlyList<PlanLookup> Lookups,
    IReadOnlyList<PlanScan> Scans,
    IReadOnlyList<PlanUnseekable> Unseekable,
    IReadOnlyList<string> Functions,
    IReadOnlyList<PlanSort> Sorts,
    IReadOnlyList<PlanColumn> NoStatistics,
    IReadOnlyList<PlanMissingIndex> Missing,
    bool OptimizerTimeout,
    bool MemoryGrant)
{
    /// <summary>A plan Veyra does not hold, or that is not XML.</summary>
    public static PlanFacts None { get; } = new([], [], [], [], [], [], [], false, false);
}
