namespace Veyra.Query.Queries.Api;

/// <summary>An index a piece of advice adds or extends (ADR 0044).</summary>
/// <param name="Database">The database; empty when the plan does not name it.</param>
/// <param name="Table">The table, as <c>schema.table</c>.</param>
/// <param name="Keys">The key columns, in order; empty when only an existing index's name is known.</param>
/// <param name="Includes">The columns to include.</param>
/// <param name="Extends">The existing index to extend instead of adding one; null to add one.</param>
public sealed record AdviceIndexResponse(
    string Database,
    string Table,
    IReadOnlyList<string> Keys,
    IReadOnlyList<string> Includes,
    string? Extends);
