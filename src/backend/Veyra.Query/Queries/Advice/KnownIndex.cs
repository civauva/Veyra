using Veyra.Core.Activity;

namespace Veyra.Query.Queries.Advice;

/// <summary>
/// An index the server has, from the agent's hourly indexes read (ADR 0020, area 9), so advice extends an index
/// instead of adding a near copy of it (ADR 0044).
/// </summary>
/// <param name="Database">The database.</param>
/// <param name="Table">The table, as <c>schema.table</c>.</param>
/// <param name="Name">The index.</param>
/// <param name="Keys">Its key columns, in order.</param>
/// <param name="Includes">Its included columns.</param>
/// <param name="Clustered">Whether it is the clustered index, which holds every column already.</param>
/// <param name="Unique">Whether it is unique or a primary key, which advice never rebuilds.</param>
internal sealed record KnownIndex(
    string Database,
    string Table,
    string Name,
    IReadOnlyList<string> Keys,
    IReadOnlyList<string> Includes,
    bool Clustered,
    bool Unique)
{
    /// <summary>The kind of record an index row is.</summary>
    public const string Kind = "sqlserver.index";

    /// <summary>Reads the indexes from the indexes read's rows, the newest row of each index.</summary>
    /// <param name="records">The rows, newest first.</param>
    /// <returns>The indexes.</returns>
    public static IReadOnlyList<KnownIndex> From(IEnumerable<ActivityRecord> records)
    {
        ArgumentNullException.ThrowIfNull(records);

        return records
            .Where(record => record.Attributes.GetValueOrDefault("row_type") == "usage")
            .GroupBy(record => record.Key, StringComparer.Ordinal)
            .Select(group => group.First())
            .Where(record => (record.Attributes.GetValueOrDefault("index_name") ?? "").Length > 0)
            .Select(record => new KnownIndex(
                record.Attributes.GetValueOrDefault("database_name") ?? "",
                record.Attributes.GetValueOrDefault("table_name") ?? "",
                record.Attributes.GetValueOrDefault("index_name") ?? "",
                Split(record.Body),
                Split(record.Attributes.GetValueOrDefault("include_columns")),
                (record.Attributes.GetValueOrDefault("index_type") ?? "") == "CLUSTERED",
                record.Attributes.GetValueOrDefault("is_unique") == "1"))
            .ToList();
    }

    private static List<string> Split(string? columns) =>
        (columns ?? "")
            .Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
            .Select(column => column.Replace("[", "", StringComparison.Ordinal).Replace("]", "", StringComparison.Ordinal))
            .ToList();
}
