namespace Veyra.Query.Queries.Advice;

/// <summary>A key or RID lookup: rows found in one index, their other columns fetched from the table (ADR 0044).</summary>
/// <param name="Table">The table.</param>
/// <param name="SoughtIndex">The index sought before the lookup, without brackets; null when the plan does not show
/// one.</param>
/// <param name="Columns">The columns the lookup fetches.</param>
/// <param name="Rows">The rows the plan estimates it looks up.</param>
internal sealed record PlanLookup(PlanTable Table, string? SoughtIndex, IReadOnlyList<string> Columns, double Rows);
