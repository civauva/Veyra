using Veyra.Query.Queries.Api;

namespace Veyra.Query.Queries.Advice;

/// <summary>
/// Turns an index a piece of advice asks for into the script a DBA reviews (ADR 0044), checked against the indexes
/// the server has: an index that already starts with the keys is extended with <c>DROP_EXISTING</c> rather than added
/// again, and an index that already covers everything needs no advice.
/// </summary>
internal static class IndexScripts
{
    private const int _maxName = 128;

    /// <summary>Resolves an index against the server's indexes and writes its script.</summary>
    /// <param name="wanted">The index the advice asks for.</param>
    /// <param name="known">The server's indexes, from the indexes read.</param>
    /// <returns>The index to add or extend and its script; null when an existing index already covers it.</returns>
    public static (AdviceIndexResponse Index, string Script)? Resolve(
        AdviceIndexResponse wanted,
        IReadOnlyList<KnownIndex> known)
    {
        ArgumentNullException.ThrowIfNull(wanted);
        ArgumentNullException.ThrowIfNull(known);

        var onTable = known
            .Where(index => SameDatabase(index.Database, wanted.Database)
                && string.Equals(Plain(index.Table), Plain(wanted.Table), StringComparison.OrdinalIgnoreCase))
            .ToList();
        // An index whose keys start with the wanted keys, or that the wanted keys start with: one index with the longer
        // keys serves both, so the existing one is widened instead of adding a near copy beside it.
        var existing = wanted.Extends is { } name
            ? onTable.FirstOrDefault(index => string.Equals(index.Name, name, StringComparison.OrdinalIgnoreCase))
            : onTable
                .Where(index => !index.Clustered && wanted.Keys.Count > 0
                    && (StartsWith(index.Keys, wanted.Keys) || StartsWith(wanted.Keys, index.Keys)))
                .OrderByDescending(index => StartsWith(index.Keys, wanted.Keys))
                .ThenBy(index => index.Keys.Count)
                .FirstOrDefault();

        if (existing is { Clustered: false, Unique: false })
        {
            var widened = wanted.Keys.Count > existing.Keys.Count && StartsWith(wanted.Keys, existing.Keys)
                ? wanted.Keys
                : existing.Keys;
            var has = existing.Keys.Concat(existing.Includes).ToHashSet(StringComparer.OrdinalIgnoreCase);
            var needed = wanted.Includes.Concat(wanted.Keys).Where(column => !has.Contains(column)).ToList();

            if (needed.Count == 0)
            {
                return null;
            }

            var includes = existing.Includes.Concat(needed)
                .Where(column => !widened.Contains(column, StringComparer.OrdinalIgnoreCase))
                .Distinct(StringComparer.OrdinalIgnoreCase)
                .ToList();
            var extended = wanted with { Keys = widened, Includes = includes, Extends = existing.Name };

            return (extended, Use(wanted.Database)
                + $"-- Rebuilds {existing.Name} with the columns the statements read; it takes more space and slows "
                + "writes to the table a little.\n"
                + $"CREATE INDEX [{existing.Name}] ON {Quoted(wanted.Table)} ({List(widened)})"
                + (includes.Count > 0 ? $" INCLUDE ({List(includes)})" : "") + " WITH (DROP_EXISTING = ON);");
        }

        if (wanted.Keys.Count == 0)
        {
            // A lookup after an index Veyra does not know the columns of: name what to add.
            return (wanted, Use(wanted.Database)
                + $"-- Add INCLUDE ({List(wanted.Includes)}) to index [{wanted.Extends}] on {Quoted(wanted.Table)}, "
                + "keeping its keys: script it from SQL Server Management Studio and rebuild it with DROP_EXISTING = ON.");
        }

        var keys = wanted.Keys.Distinct(StringComparer.OrdinalIgnoreCase).ToList();
        var include = wanted.Includes
            .Where(column => !keys.Contains(column, StringComparer.OrdinalIgnoreCase))
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .ToList();
        var table = Plain(wanted.Table).Split('.')[^1];
        var indexName = $"IX_{table}_{string.Join('_', keys)}";
        indexName = indexName.Length <= _maxName ? indexName : indexName[.._maxName];

        return (wanted with { Keys = keys, Includes = include, Extends = null }, Use(wanted.Database)
            + $"CREATE INDEX [{indexName}] ON {Quoted(wanted.Table)} ({List(keys)})"
            + (include.Count > 0 ? $" INCLUDE ({List(include)})" : "") + ";");
    }

    private static bool StartsWith(IReadOnlyList<string> keys, IReadOnlyList<string> prefix) =>
        keys.Count >= prefix.Count
        && prefix.Select((column, i) => string.Equals(keys[i], column, StringComparison.OrdinalIgnoreCase)).All(same => same);

    private static bool SameDatabase(string known, string wanted) =>
        wanted.Length == 0 || string.Equals(known, wanted, StringComparison.OrdinalIgnoreCase);

    private static string Use(string database) => database.Length == 0 ? "" : $"USE [{database}];\n";

    private static string Quoted(string table) =>
        string.Join('.', Plain(table).Split('.').Select(part => $"[{part}]"));

    private static string List(IEnumerable<string> columns) => string.Join(", ", columns.Select(column => $"[{column}]"));

    private static string Plain(string name) =>
        name.Replace("[", "", StringComparison.Ordinal).Replace("]", "", StringComparison.Ordinal);
}
