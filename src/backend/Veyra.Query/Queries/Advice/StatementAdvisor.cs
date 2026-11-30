using System.Globalization;
using Veyra.Query.Queries.Api;

namespace Veyra.Query.Queries.Advice;

/// <summary>
/// The tuning advisor's rules for one statement (ADR 0044): from its newest plan's facts and its figures, what is
/// wrong, why it costs time, what to do, and a script where one applies, the worst first. Pure; tested without a
/// database.
/// </summary>
internal static class StatementAdvisor
{
    /// <summary>The rows a lookup fetches from which it is a warning, not a caution.</summary>
    public const double ManyLookups = 1_000;

    /// <summary>The pages read per run from which reading is named as the cost: 10,000 pages are 80 MB.</summary>
    public const double HeavyReads = 10_000;

    /// <summary>How many times its CPU time a statement's elapsed time is when it waits more than it works.</summary>
    public const double Waiting = 3;

    /// <summary>The elapsed seconds over the range below which waiting is not worth advice.</summary>
    public const double WorthWaiting = 1;

    // The order of the rules within one severity: what usually saves the most first.
    private static readonly string[] _order =
    [
        "regression", "no-join-predicate", "implicit-conversion", "unseekable", "key-lookup", "large-scan",
        "missing-index", "scalar-function", "costly-sort", "spill", "memory-grant", "no-statistics",
        "optimizer-timeout", "waiting", "heavy-reads",
    ];

    /// <summary>Advises on a statement.</summary>
    /// <param name="statement">The statement and its figures over the range.</param>
    /// <param name="findings">The findings its row already names (ADR 0020): regression, implicit conversion, spill,
    /// join without a predicate, and missing index.</param>
    /// <param name="facts">What its newest plan shows.</param>
    /// <param name="serverSeconds">The server's statement time over the range, for the statement's share.</param>
    /// <param name="known">The server's indexes, so index advice extends an index rather than adding a copy.</param>
    /// <returns>The advice, the worst first.</returns>
    public static IReadOnlyList<AdviceResponse> Advise(
        Statement statement,
        IReadOnlyList<PlanWarningResponse> findings,
        PlanFacts facts,
        double serverSeconds,
        IReadOnlyList<KnownIndex> known)
    {
        ArgumentNullException.ThrowIfNull(statement);
        ArgumentNullException.ThrowIfNull(findings);
        ArgumentNullException.ThrowIfNull(facts);
        ArgumentNullException.ThrowIfNull(known);

        var share = serverSeconds > 0 ? Math.Min(1, statement.Seconds / serverSeconds) : 0;
        var advice = new List<AdviceResponse>();

        AdviceResponse Make(string kind, string severity, string title, string why, string fix, string? script = null) =>
            new(kind, severity, title, why, fix, script, share);

        void Index(string kind, string severity, string title, string why, string fix, AdviceIndexResponse wanted)
        {
            if (IndexScripts.Resolve(wanted, known) is { } resolved)
            {
                advice.Add(Make(kind, severity, title, why, fix, resolved.Script) with { Index = resolved.Index });
            }
        }

        // The findings the row already names, but the missing index, which the plan's facts give with its columns.
        advice.AddRange(findings
            .Where(finding => finding.Kind != "missing-index")
            .Select(finding => Make(finding.Kind, finding.Severity, finding.Title, finding.Detail, finding.Fix, finding.Script)));

        foreach (var missing in facts.Missing)
        {
            Index(
                "missing-index",
                missing.Impact >= 50 ? "warning" : "caution",
                Text($"Missing index on {missing.Table.Display} ({string.Join(", ", missing.Keys)}), estimated gain {missing.Impact:0}%"),
                "SQL Server noted, while it compiled this plan, that this index would make the statement that much cheaper.",
                "Add the index; it makes these reads faster and every write to the table a little slower.",
                new AdviceIndexResponse(missing.Table.Database, missing.Table.Display, missing.Keys, missing.Includes, null));
        }

        foreach (var lookup in facts.Lookups)
        {
            var columns = string.Join(", ", lookup.Columns);
            var index = lookup.SoughtIndex ?? "the index it seeks";

            Index(
                "key-lookup",
                lookup.Rows >= ManyLookups ? "warning" : "caution",
                Text($"Lookups on {lookup.Table.Display}: about {lookup.Rows:N0} rows fetched one by one"),
                $"SQL Server finds the rows in {index}, then reads {columns} from the table for each row: one more read a row.",
                $"Add {columns} to {index} as included columns, so the index answers the statement alone.",
                new AdviceIndexResponse(
                    lookup.Table.Database,
                    lookup.Table.Display,
                    [],
                    lookup.Columns,
                    lookup.SoughtIndex));
        }

        foreach (var scan in facts.Scans)
        {
            Index(
                "large-scan",
                "warning",
                Text($"Reads all {scan.TableRows:N0} rows of {scan.Table.Display} to keep about {scan.RowsKept:N0}"),
                $"No index lets SQL Server seek {Shorten(scan.Predicate)}, so every run reads the whole table (estimated).",
                $"Index {string.Join(", ", scan.Columns)}: columns compared with = first, then those compared by range.",
                new AdviceIndexResponse(scan.Table.Database, scan.Table.Display, scan.Columns, [], null));
        }

        foreach (var condition in facts.Unseekable)
        {
            var (title, fix) = condition.Function switch
            {
                "like" => (
                    $"LIKE with a leading wildcard on {condition.Column}",
                    "Search with a prefix, such as LIKE 'smith%', or use full-text search to find words inside the text."),
                "isnull" or "coalesce" => (
                    $"{condition.Function.ToUpperInvariant()} around {condition.Column} keeps SQL Server from seeking",
                    $"Compare {condition.Column} itself, and handle NULL apart: ({condition.Column} = @value OR {condition.Column} IS NULL)."),
                "year" or "month" or "day" or "datepart" or "datename" or "dateadd" or "datediff" => (
                    $"{condition.Function.ToUpperInvariant()} around {condition.Column} keeps SQL Server from seeking",
                    $"Compare {condition.Column} with a range instead: {condition.Column} >= @start AND {condition.Column} < @end."),
                "upper" or "lower" => (
                    $"{condition.Function.ToUpperInvariant()} around {condition.Column} keeps SQL Server from seeking",
                    $"Compare {condition.Column} itself; a case-insensitive collation already ignores case."),
                "convert" or "cast" => (
                    $"A conversion of {condition.Column} keeps SQL Server from seeking",
                    $"Convert the value you compare with to {condition.Column}'s type, not the column."),
                _ => (
                    $"{condition.Function.ToUpperInvariant()} around {condition.Column} keeps SQL Server from seeking",
                    $"Rewrite the condition so {condition.Column} stands alone on one side of the comparison."),
            };

            advice.Add(Make(
                "unseekable",
                "warning",
                title,
                $"The condition {Shorten(condition.Expression)} is worked out for every row's value first, so no index on {condition.Column} can be sought.",
                fix));
        }

        foreach (var function in facts.Functions)
        {
            advice.Add(Make(
                "scalar-function",
                "caution",
                $"Scalar function {function} runs once a row",
                "SQL Server calls it for every row, one at a time, and cannot run that part in parallel.",
                "On SQL Server 2019 and later, check whether it can be inlined (is_inlineable in sys.sql_modules); "
                + "otherwise rewrite it as an inline table-valued function or a join."));
        }

        foreach (var sort in facts.Sorts)
        {
            advice.Add(Make(
                "costly-sort",
                "caution",
                Text($"A sort costs {sort.Share * 100:0}% of the plan"),
                "SQL Server sorts the rows itself on every run, using memory, and spills to tempdb when that runs short.",
                sort.Columns.Count > 0
                    ? $"An index whose keys end with {string.Join(", ", sort.Columns)}, after the columns compared with =, gives the rows in that order."
                    : "An index whose keys give the order the statement asks for lets SQL Server read the rows in order."));
        }

        foreach (var column in facts.NoStatistics)
        {
            var statistic = $"st_{column.Table.Name}_{column.Column}";

            advice.Add(Make(
                "no-statistics",
                "caution",
                $"No statistics on {column.Table.Display}.{column.Column}",
                "Without statistics SQL Server guesses how many rows match, and a wrong guess picks a wrong plan.",
                "Create them, and check that AUTO_CREATE_STATISTICS is on for the database.",
                (column.Table.Database.Length > 0 ? $"USE [{column.Table.Database}];\n" : "")
                + $"CREATE STATISTICS [{statistic}] ON {column.Table.Quoted} ([{column.Column}]);"));
        }

        if (facts.OptimizerTimeout)
        {
            advice.Add(Make(
                "optimizer-timeout",
                "caution",
                "SQL Server stopped looking for a better plan",
                "The statement is so complex that the optimizer timed out and kept the best plan it had found so far.",
                "Split it: stage parts in temporary tables, and leave out joins and views it does not need."));
        }

        if (facts.MemoryGrant)
        {
            advice.Add(Make(
                "memory-grant",
                "caution",
                "Its memory grant is far off",
                "SQL Server reserved much more or less memory than the statement used, sized from wrong row estimates.",
                "Update the statistics of the tables it reads; a grant far too large keeps other statements waiting."));
        }

        if (statement.Seconds >= WorthWaiting && statement.Cpu * Waiting <= statement.Seconds)
        {
            advice.Add(Make(
                "waiting",
                "caution",
                Text($"Waits {(1 - (statement.Cpu / statement.Seconds)) * 100:0}% of its time"),
                "It spends more time waiting, for locks, the disk, or the network, than working, so indexes help it less.",
                "See its waits below and the Blocking tab: long lock waits come from the statements that hold the locks."));
        }

        if (statement.Runs > 0 && statement.Reads / (double)statement.Runs >= HeavyReads)
        {
            var pages = statement.Reads / (double)statement.Runs;

            advice.Add(Make(
                "heavy-reads",
                "caution",
                Text($"Reads {pages * 8 / 1024:N0} MB a run"),
                Text($"It reads {pages:N0} pages of 8 KB on every run, from memory or disk: the cost the other advice reduces."),
                "Start with the advice above; without any, look at the plan's costliest operator."));
        }

        return advice
            .OrderBy(one => one.Severity == "warning" ? 0 : 1)
            .ThenBy(one => Array.IndexOf(_order, one.Kind) is var rank and >= 0 ? rank : _order.Length)
            .ToList();
    }

    private static string Text(FormattableString text) => text.ToString(CultureInfo.InvariantCulture);

    private static string Shorten(string text) => text.Length <= 120 ? text : text[..120] + "…";
}
