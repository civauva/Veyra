using System.Globalization;
using Veyra.Query.Queries.Api;

namespace Veyra.Query.Queries.Advice;

/// <summary>
/// Merges the advice of a server's busiest statements into its tuning list (ADR 0044): index advice per table and
/// keys, other advice per rule and title, each with the statements it helps, ranked by severity and then by their
/// time. Pure; tested without a database.
/// </summary>
internal static class TuningPlanner
{
    /// <summary>The busiest statements advised on.</summary>
    public const int MaxStatements = 30;

    /// <summary>The most fixes listed in Advanced.</summary>
    public const int MaxItems = 20;

    /// <summary>The fixes listed in Simple.</summary>
    public const int SimpleItems = 5;

    /// <summary>Builds the list.</summary>
    /// <param name="advised">Each statement, its name, and its advice.</param>
    /// <param name="serverSeconds">The server's statement time over the range.</param>
    /// <param name="known">The server's indexes, so a merged index is checked again.</param>
    /// <param name="simple">Whether to keep to what Simple shows.</param>
    /// <returns>The fixes.</returns>
    public static IReadOnlyList<TuningItemResponse> Plan(
        IEnumerable<(Statement Statement, string Name, IReadOnlyList<AdviceResponse> Advice)> advised,
        double serverSeconds,
        IReadOnlyList<KnownIndex> known,
        bool simple)
    {
        ArgumentNullException.ThrowIfNull(advised);
        ArgumentNullException.ThrowIfNull(known);

        var entries = advised
            .SelectMany(one => one.Advice.Select(advice => (one.Statement, one.Name, Advice: advice)))
            .ToList();

        var items = entries
            .GroupBy(entry => Key(entry.Advice), StringComparer.OrdinalIgnoreCase)
            .Select(group =>
            {
                var statements = group
                    .GroupBy(entry => entry.Statement.Hash, StringComparer.Ordinal)
                    .Select(byStatement => byStatement.First())
                    .Select(entry => new TuningStatementResponse(entry.Statement.Hash, entry.Name, entry.Statement.Seconds))
                    .OrderByDescending(statement => statement.Seconds)
                    .ToList();
                var seconds = statements.Sum(statement => statement.Seconds);
                var share = serverSeconds > 0 ? Math.Min(1, seconds / serverSeconds) : 0;
                var advice = group.Any(entry => entry.Advice.Index is not null) && statements.Count > 1
                    ? MergedIndex(group.Select(entry => entry.Advice).ToList(), statements.Count, known)
                    : group.First().Advice;

                return advice is null ? null : new TuningItemResponse(advice with { Share = share }, statements, seconds, share);
            })
            .OfType<TuningItemResponse>()
            .OrderBy(item => item.Advice.Severity == "warning" ? 0 : 1)
            .ThenByDescending(item => item.Seconds)
            .ToList();

        return items.Take(simple ? SimpleItems : MaxItems).ToList();
    }

    // Index advice merges per table and keys, or per table and the index it extends; other advice per rule and title.
    private static string Key(AdviceResponse advice) => advice.Index is { } index
        ? $"index|{index.Database}|{index.Table}|"
            + (index.Extends is { } extends ? $"extends:{extends}" : string.Join(',', index.Keys))
        : $"{advice.Kind}|{advice.Title}";

    private static AdviceResponse? MergedIndex(List<AdviceResponse> advice, int statements, IReadOnlyList<KnownIndex> known)
    {
        var first = advice[0].Index!;
        var includes = advice
            .SelectMany(one => one.Index?.Includes ?? [])
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .ToList();

        // The longest keys win: the others start with them, so one index with the longest serves every statement.
        var keys = advice.Select(one => one.Index?.Keys ?? []).MaxBy(columns => columns.Count) ?? first.Keys;

        if (IndexScripts.Resolve(first with { Keys = keys, Includes = includes }, known) is not { } resolved)
        {
            return null;
        }

        var reasons = advice.Select(one => one.Kind switch
            {
                "key-lookup" => "lookups",
                "large-scan" => "a scan of the table",
                "missing-index" => "SQL Server's missing index",
                _ => one.Kind,
            })
            .Distinct(StringComparer.Ordinal);
        var title = resolved.Index.Extends is { } extends
            ? $"Extend {extends} on {first.Table}"
            : $"Add an index on {first.Table} ({string.Join(", ", resolved.Index.Keys)})";

        return new AdviceResponse(
            "index",
            advice.Any(one => one.Severity == "warning") ? "warning" : "caution",
            title,
            string.Create(
                CultureInfo.InvariantCulture,
                $"One index answers {statements} statements: {string.Join(", ", reasons)}."),
            "Review the script and add it; it makes these statements' reads faster and every write to the table a little slower.",
            resolved.Script,
            0)
        {
            Index = resolved.Index,
        };
    }
}
