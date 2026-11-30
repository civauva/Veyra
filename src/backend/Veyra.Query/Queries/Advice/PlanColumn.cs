namespace Veyra.Query.Queries.Advice;

/// <summary>A column of a table, as a plan names it (ADR 0044).</summary>
/// <param name="Table">The table.</param>
/// <param name="Column">The column, without brackets.</param>
internal sealed record PlanColumn(PlanTable Table, string Column);
