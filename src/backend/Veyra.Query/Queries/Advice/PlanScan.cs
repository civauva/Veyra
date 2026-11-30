namespace Veyra.Query.Queries.Advice;

/// <summary>A scan of a large table that keeps few of its rows (ADR 0044).</summary>
/// <param name="Table">The table.</param>
/// <param name="TableRows">The rows in the table, as the plan estimates them.</param>
/// <param name="RowsKept">The rows the scan keeps, as the plan estimates them.</param>
/// <param name="Columns">The table's columns its predicate compares.</param>
/// <param name="Predicate">The predicate, as SQL Server writes it.</param>
internal sealed record PlanScan(
    PlanTable Table,
    double TableRows,
    double RowsKept,
    IReadOnlyList<string> Columns,
    string Predicate);
