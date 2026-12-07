using Veyra.Alerting.Api;
using Veyra.Core.Uptime;

namespace Veyra.Alerting.Advice;

/// <summary>
/// Turns a page of the Advice list as it was read into the answer (ADR 0067): each row worded, with its thing and
/// where it opens, and the things counted. Pure; tested without a database.
/// </summary>
internal static class AdviceResponses
{
    /// <summary>Builds the answer.</summary>
    /// <param name="page">The page as read.</param>
    /// <param name="checks">The uptime checks, which name a check by its ID.</param>
    /// <param name="showSqlText">Whether the person's teams show SQL text; a statement is hidden otherwise.</param>
    /// <returns>The answer.</returns>
    public static AdviceListResponse From(AdvicePage page, IReadOnlyList<CheckHealth> checks, bool showSqlText)
    {
        ArgumentNullException.ThrowIfNull(page);
        ArgumentNullException.ThrowIfNull(checks);

        var things = page.Things
            .Select(count => (Thing: AdviceThings.Of(
                count.ThingKind,
                count.Environment.Length == 0 ? null : count.Environment,
                count.BlockKind,
                count.BlockName,
                count.ThingPart,
                count.JobSource,
                checks), count.Count))
            .GroupBy(entry => entry.Thing.Id)
            .Select(group => new AdviceThingResponse(
                group.Key.ToString(),
                group.Key.Kind,
                group.Key.Environment,
                group.First().Thing.Name,
                group.Sum(entry => entry.Count)))
            .OrderByDescending(thing => thing.Count)
            .ThenBy(thing => thing.Name, StringComparer.OrdinalIgnoreCase)
            .ThenBy(thing => thing.Thing, StringComparer.Ordinal)
            .ToList();

        return new AdviceListResponse(
            [.. page.Rows.Select(row => Row(row, checks, showSqlText))],
            things,
            page.Total,
            page.Next?.Encode());
    }

    /// <summary>One row as the person may see it.</summary>
    /// <param name="row">The row as read.</param>
    /// <param name="checks">The uptime checks.</param>
    /// <param name="showSqlText">Whether the person's teams show SQL text.</param>
    /// <returns>The row.</returns>
    public static AdviceRowResponse Row(AdviceRow row, IReadOnlyList<CheckHealth> checks, bool showSqlText)
    {
        ArgumentNullException.ThrowIfNull(row);
        ArgumentNullException.ThrowIfNull(checks);

        var thing = AdviceThings.Of(
            row.ThingKind,
            row.Environment,
            row.BlockKind,
            row.BlockName,
            row.ThingPart,
            row.JobSource,
            checks);
        var (title, why, fix, script, part, link) = row.Source switch
        {
            AdviceSources.Alert => Alert(row, showSqlText),
            AdviceSources.NPlusOne => NPlusOne(row, showSqlText),
            _ => (row.Title ?? "", row.Why ?? "", row.Fix ?? "", row.Script, row.Part, row.Link ?? ""),
        };

        return new AdviceRowResponse(
            row.Id,
            row.Source,
            thing.Id.ToString(),
            thing.Id.Kind,
            thing.Id.Environment,
            thing.Name,
            part,
            title,
            why,
            fix,
            script,
            row.Severity.ToString(),
            row.Impact,
            row.Since,
            row.CameBackAt,
            link);
    }

    private static (string, string, string, string?, string?, string) Alert(AdviceRow row, bool showSqlText)
    {
        var (title, why, fix, part) = AdviceWords.Alert(row, showSqlText);

        return (title, why, fix, null, part, AdviceWords.AlertLink(row));
    }

    private static (string, string, string, string?, string?, string) NPlusOne(AdviceRow row, bool showSqlText)
    {
        var (title, why, fix) = AdviceWords.NPlusOne(row, showSqlText);

        return (title, why, fix, null, row.Part, AdviceWords.RouteLink(row));
    }
}
