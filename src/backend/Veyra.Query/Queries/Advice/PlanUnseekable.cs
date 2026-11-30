namespace Veyra.Query.Queries.Advice;

/// <summary>A condition that keeps SQL Server from seeking a column's index (ADR 0044).</summary>
/// <param name="Table">The column's table.</param>
/// <param name="Column">The column.</param>
/// <param name="Expression">The condition, as SQL Server writes it.</param>
/// <param name="Function">The function around the column, such as <c>isnull</c>; <c>like</c> for a leading
/// wildcard.</param>
internal sealed record PlanUnseekable(PlanTable Table, string Column, string Expression, string Function);
