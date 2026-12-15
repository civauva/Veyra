using Veyra.Core.Activity;
using Veyra.Core.Security;
using Veyra.Query.Live;
using Veyra.Query.Metrics;
using Veyra.Query.Queries;
using Veyra.Query.Systems;
using Veyra.Query.Waits.Api;

namespace Veyra.Query.Waits;

/// <summary>
/// Turns a database server's wait totals into the waits by hour, and the live view's waiting reads into the statements
/// that waited in a pick (ADR 0058). Pure; tested without a database.
/// </summary>
internal static class WaitsView
{
    /// <summary>A row per wait type, as SQL Server names it.</summary>
    public const string ByType = "type";

    /// <summary>A row per category of wait types, in plain words.</summary>
    public const string ByCategory = "category";

    /// <summary>The rows listed when the request names no limit.</summary>
    public const int DefaultRows = 12;

    /// <summary>The most rows a request may ask for.</summary>
    public const int MaxRows = 100;

    /// <summary>Builds the waits by hour.</summary>
    /// <param name="data">The server's <c>sqlserver.os.wait.duration</c> series over the window.</param>
    /// <param name="group"><see cref="ByType"/> or <see cref="ByCategory"/>.</param>
    /// <param name="system">Whether the idle waits of the server's background tasks are listed (VEY-64).</param>
    /// <param name="limit">The most rows.</param>
    /// <returns>The rows, the most waited first.</returns>
    public static WaitsByHourResponse ByHour(SeriesData data, string group, bool system, int limit)
    {
        ArgumentNullException.ThrowIfNull(data);

        var window = data.Window;
        var starts = window.Starts;
        var rows = data.Named(SqlServerNames.WaitTime)
            .Select(series => (Series: series, Type: MetricNames.Attribute(series, "wait.type") ?? ""))
            .Where(one => one.Type.Length > 0 && (system || !SystemObjects.IsIdleWait(one.Type)))
            .GroupBy(one => group == ByCategory ? SqlServerWaits.Explain(one.Type).Category : one.Type)
            .Select(row =>
            {
                // The seconds waited are what the running totals rose by in each step (VEY-103).
                var rises = data.Rises(row.Select(one => one.Series));
                double?[] cells = [.. starts.Select(start => rises.TryGetValue(start, out var seconds) ? Math.Max(0, seconds) : (double?)null)];
                var valued = cells.OfType<double>().ToList();
                var types = row.Select(one => one.Type).Distinct(StringComparer.Ordinal).Order(StringComparer.Ordinal).ToList();
                var explained = SqlServerWaits.Explain(types[0]);

                return new WaitRowResponse(
                    row.Key,
                    explained.Category,
                    group == ByCategory ? explained.Category : explained.Simple,
                    types,
                    valued.Sum(),
                    valued.Count == 0 ? null : valued.Average(),
                    cells,
                    types.All(SystemObjects.IsIdleWait));
            })
            .Where(row => row.Seconds > 0)
            .OrderByDescending(row => row.Seconds)
            .ThenBy(row => row.Key, StringComparer.Ordinal)
            .ToList();
        var listed = rows.Take(limit).ToList();

        return new WaitsByHourResponse(
            window.Range,
            (int)window.Bucket.TotalSeconds,
            group,
            starts,
            listed,
            rows.Count,
            listed.SelectMany(row => row.Cells).Max() ?? 0)
        {
            From = window.From,
            To = window.End,
        };
    }

    /// <summary>The statements that waited, with their runs, plans' findings, and advice, ranked and masked.</summary>
    /// <param name="waited">The statements the live view saw waiting.</param>
    /// <param name="advised">The statements' figures and advice over the pick, by query hash.</param>
    /// <param name="sort">The order of the rows.</param>
    /// <param name="limit">The most rows.</param>
    /// <param name="access">The person's access, whose teams may hide SQL text (ADR 0047).</param>
    /// <returns>The rows.</returns>
    public static List<WaitedStatementResponse> Statements(
        WaitedStatements waited,
        IReadOnlyDictionary<string, AdvisedStatement> advised,
        WaitSort sort,
        int limit,
        CallerAccess access)
    {
        ArgumentNullException.ThrowIfNull(waited);
        ArgumentNullException.ThrowIfNull(advised);
        ArgumentNullException.ThrowIfNull(sort);
        ArgumentNullException.ThrowIfNull(access);

        var rows = waited.Statements.Select(statement =>
        {
            var known = statement.QueryHash.Length == 0 ? null : advised.GetValueOrDefault(statement.QueryHash);
            long? runs = known?.Statement.Runs is > 0 and var count ? count : null;
            var blocker = statement.BlockedBy;

            return new WaitedStatementResponse(
                statement.QueryHash,
                statement.Database,
                // A command has no statement to name; its command says what it is.
                statement.Command.Length > 0 ? statement.Command : StatementNames.Describe(statement.Text),
                SensitiveData.Text(statement.Text, access.ShowSqlText)!,
                statement.Waited.TotalSeconds,
                statement.Samples,
                statement.Sessions,
                runs,
                runs is { } ran ? statement.Waited.TotalMilliseconds / ran : null,
                statement.LongestWait.TotalMilliseconds,
                statement.WaitTypes,
                statement.PlanHashes,
                blocker is null
                    ? null
                    : new WaitBlockerResponse(
                        blocker.SessionId,
                        blocker.Program,
                        blocker.Host,
                        blocker.QueryHash,
                        blocker.Text.Length == 0 ? "" : StatementNames.Describe(blocker.Text),
                        SensitiveData.Text(blocker.Text, access.ShowSqlText)!,
                        blocker.Samples),
                known?.Row.Findings ?? [],
                known?.Advice ?? [],
                statement.Command,
                statement.Program);
        });

        return [.. sort.Apply(rows).Take(limit)];
    }
}
