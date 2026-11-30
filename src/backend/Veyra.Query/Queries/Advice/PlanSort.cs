namespace Veyra.Query.Queries.Advice;

/// <summary>A sort that costs a large share of the plan (ADR 0044).</summary>
/// <param name="Share">Its own share of the plan's estimated cost, from 0 to 1.</param>
/// <param name="Table">The table its first order column belongs to, when the plan says.</param>
/// <param name="Columns">The columns it orders by, in order.</param>
internal sealed record PlanSort(double Share, PlanTable? Table, IReadOnlyList<string> Columns);
