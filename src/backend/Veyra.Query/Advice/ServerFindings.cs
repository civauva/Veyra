using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using Veyra.Core.Advice;
using Veyra.Core.Alerts;
using Veyra.Query.Queries.Api;
using Veyra.Query.Server.Api;
using Veyra.Query.Storage.Api;

namespace Veyra.Query.Advice;

/// <summary>
/// Turns what a SQL Server's pages work out into the findings the Advice list stores (ADR 0067): the findings of its
/// Server area, its configuration, its storage, and its indexes, and the fixes of its tuning list. The rules stay
/// where the pages have them; this only names each finding, ranks it, and says where it shows. Pure; tested without a
/// database.
/// </summary>
internal static partial class ServerFindings
{
    /// <summary>The Server area, where the server's own findings and its configuration show.</summary>
    public const string ServerArea = "server";

    /// <summary>The Storage area, where the databases' findings and the index advice show.</summary>
    public const string StorageArea = "storage";

    /// <summary>The Queries area, where the tuning list shows.</summary>
    public const string QueriesArea = "queries";

    /// <summary>The server's findings, from what its pages read.</summary>
    /// <param name="engine">The engine.</param>
    /// <param name="server">The server.</param>
    /// <param name="view">The Server area; null when the server sent nothing for it.</param>
    /// <param name="configuration">The configuration; null when not read.</param>
    /// <param name="storage">The storage; null when the server sent no storage read.</param>
    /// <param name="indexes">The index advice; null when not read.</param>
    /// <returns>The findings, each key once.</returns>
    public static IReadOnlyList<FoundFinding> Of(
        string engine,
        string server,
        ServerResponse? view,
        ConfigurationResponse? configuration,
        StorageResponse? storage,
        IndexesResponse? indexes)
    {
        ArgumentNullException.ThrowIfNull(engine);
        ArgumentNullException.ThrowIfNull(server);

        var serverLink = AreaPath(engine, server, ServerArea);
        var storageLink = AreaPath(engine, server, StorageArea);
        var found = new List<FoundFinding>();

        found.AddRange((view?.Findings ?? []).Select(finding => Found("server", finding, null, serverLink)));
        found.AddRange(
            (configuration?.Findings ?? []).Select(finding => Found("configuration", finding, null, serverLink)));
        found.AddRange((storage?.NeedsDoing ?? []).Select(item =>
            Found("storage", item.Finding, item.Database, storageLink)));
        found.AddRange((indexes?.Findings ?? []).Select(finding => Found("indexes", finding, null, storageLink)));

        return [.. found.DistinctBy(finding => finding.Key, StringComparer.Ordinal)];
    }

    /// <summary>The fixes of the server's tuning list, each with its share of the server's statement time.</summary>
    /// <param name="engine">The engine.</param>
    /// <param name="server">The server.</param>
    /// <param name="tuning">The tuning list.</param>
    /// <returns>The findings, each key once.</returns>
    public static IReadOnlyList<FoundFinding> Tuning(string engine, string server, TuningResponse tuning)
    {
        ArgumentNullException.ThrowIfNull(engine);
        ArgumentNullException.ThrowIfNull(server);
        ArgumentNullException.ThrowIfNull(tuning);

        return
        [
            .. tuning.Items
                .Select(item =>
                {
                    var advice = item.Advice;
                    var database = advice.Index?.Database is { Length: > 0 } named ? named : null;

                    // One statement's fix opens the statement; one that helps several opens the server's list.
                    var link = item.Statements.Count == 1
                        ? AreaPath(engine, server, QueriesArea) + "/"
                            + Uri.EscapeDataString(item.Statements[0].QueryHash)
                        : AreaPath(engine, server, QueriesArea);

                    return new FoundFinding(
                        Cut(TuningKey(item)),
                        database,
                        advice.Title,
                        advice.Why,
                        advice.Fix,
                        advice.Script,
                        LevelOf(advice.Severity),
                        Math.Clamp(item.Share, 0, 1),
                        link);
                })
                .DistinctBy(finding => finding.Key, StringComparer.Ordinal),
        ];
    }

    /// <summary>
    /// The level of a page's finding: <c>critical</c> and <c>warning</c> need care; anything else, such as
    /// <c>caution</c>, is advice.
    /// </summary>
    /// <param name="severity">The severity as the page spells it.</param>
    /// <returns><see cref="AlertSeverity.Warning"/> or <see cref="AlertSeverity.Advice"/>.</returns>
    public static AlertSeverity LevelOf(string? severity) =>
        string.Equals(severity, "critical", StringComparison.OrdinalIgnoreCase)
        || string.Equals(severity, "warning", StringComparison.OrdinalIgnoreCase)
            ? AlertSeverity.Warning
            : AlertSeverity.Advice;

    /// <summary>The app path of an area of a database server, as the app's routes name it.</summary>
    /// <param name="engine">The engine.</param>
    /// <param name="server">The server.</param>
    /// <param name="area">The area, such as <c>storage</c>.</param>
    /// <returns>For example <c>/databases/microsoft.sql_server/sql-01/storage</c>.</returns>
    public static string AreaPath(string engine, string server, string area) =>
        $"/databases/{Uri.EscapeDataString(engine)}/{Uri.EscapeDataString(server)}/{area}";

    /// <summary>
    /// A title without its figures, so a finding whose figures move, such as "uses 85% of the CPU", stays the same
    /// finding from one read to the next.
    /// </summary>
    /// <param name="title">The title.</param>
    /// <returns>The title with each number as <c>#</c>.</returns>
    public static string Steady(string title) => Figures().Replace(title, "#");

    // A page's finding: the area it came from, its kind, its database, and its title without figures name it.
    private static FoundFinding Found(string area, PlanWarningResponse finding, string? database, string link) =>
        new(
            Cut($"{area}|{finding.Kind}|{database}|{Steady(finding.Title)}"),
            database,
            finding.Title,
            finding.Detail,
            finding.Fix,
            finding.Script,
            LevelOf(finding.Severity),
            null,
            link);

    // A tuning fix: an index by its table and keys, or the index it extends, as the tuning list merges them; any other
    // fix by its rule, its busiest statement, and its title without figures.
    private static string TuningKey(TuningItemResponse item) => item.Advice.Index is { } index
        ? $"index|{index.Database}|{index.Table}|"
            + (index.Extends is { } extends ? $"extends:{extends}" : string.Join(',', index.Keys))
        : string.Join(
            '|',
            item.Advice.Kind,
            item.Statements.Count > 0 ? item.Statements[0].QueryHash : "",
            Steady(item.Advice.Title));

    // A key too long to index keeps its start and a hash of the whole, so two long keys stay apart.
    private static string Cut(string key) =>
        key.Length <= FoundFinding.MaxKey
            ? key
            : string.Concat(
                key.AsSpan(0, FoundFinding.MaxKey - 33),
                "#",
                Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(key))).AsSpan(0, 32));

    [GeneratedRegex(@"\d[\d.,]*")]
    private static partial Regex Figures();
}
