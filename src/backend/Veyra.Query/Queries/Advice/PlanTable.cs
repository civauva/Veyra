namespace Veyra.Query.Queries.Advice;

/// <summary>A table a plan reads, as the plan names it (ADR 0044).</summary>
/// <param name="Database">The database, without brackets; empty when the plan does not say.</param>
/// <param name="Schema">The schema, without brackets, such as <c>dbo</c>.</param>
/// <param name="Name">The table, without brackets.</param>
internal sealed record PlanTable(string Database, string Schema, string Name)
{
    /// <summary>The table as people read it and as the indexes read names it: <c>schema.table</c>.</summary>
    public string Display => $"{Schema}.{Name}";

    /// <summary>The table as a script names it: <c>[schema].[table]</c>.</summary>
    public string Quoted => $"[{Schema}].[{Name}]";
}
