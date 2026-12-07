using System.Globalization;
using Veyra.Alerting.Alerts;
using Veyra.Alerting.Catalog;
using Veyra.Alerting.Notifications;
using Veyra.Core.Alerts;
using Veyra.Core.Security;

namespace Veyra.Alerting.Advice;

/// <summary>
/// The words of the Advice list's rows that are not stored with them (ADR 0067): an advice alert's title from its
/// headline, and why and how to fix it from its rule; an N+1 finding's from its route and statement. Each row also
/// says where it opens. Pure; tested without a database.
/// </summary>
internal static class AdviceWords
{
    /// <summary>Why an N+1 costs time, the same for the finding and its alert.</summary>
    public const string NPlusOneWhy =
        "One request runs the same statement once per item: the N+1 pattern, usually a lazy load inside a loop. Each "
        + "extra round trip makes the route slower as the data grows.";

    /// <summary>How to fix an N+1.</summary>
    public const string NPlusOneFix =
        "Load the rows in one query instead of one per item: an Include or a join in the ORM, or one query with IN "
        + "over the keys.";

    // What an alert without words of its own says to do.
    private const string _open = "Open the alert for what it means and how to fix it.";

    // What the route and the statement of an N+1 alert's part are parted by (NPlusOneRule.Part).
    private const string _partSeparator = " · ";

    // The rules that only advise, or that start as advice, with words of their own; any other rule's alert at the
    // Advice level says so and leads to its alert.
    private static readonly Dictionary<string, (string Why, string Fix)> _rules = new(StringComparer.Ordinal)
    {
        [AlertRules.NPlusOne] = (NPlusOneWhy, NPlusOneFix),
        [AlertRules.DiskFilling] = (
            "At the pace of its last day, the disk is full within the advice days. Nothing has failed yet; this is the "
            + "time to act.",
            "See what grows: log files, database files, and backups are the usual causes. Clean up or move them, or "
            + "give the disk more space."),
        [AlertRules.DatabaseLongQuery] = (
            "A query has run for a long time. It may hold locks, use much of the CPU or disk, or wait for something "
            + "itself.",
            "See it on the server's Live area. If it should not run that long, ask its owner, or end it."),
        [AlertRules.CertificateExpiry] = (
            "The certificate the checked server presents expires soon. Once it expires, browsers and programs refuse "
            + "the site.",
            "Renew the certificate, or find why its automatic renewal stopped, then install it on the server, its "
            + "proxy, or its load balancer."),
    };

    /// <summary>The title, why, and fix of an advice alert.</summary>
    /// <param name="row">The alert's row.</param>
    /// <param name="showSqlText">
    /// Whether the person's teams show SQL text; an N+1 alert's part holds a statement.
    /// </param>
    /// <returns>The words, and its part as the person may see it.</returns>
    public static (string Title, string Why, string Fix, string? Part) Alert(AdviceRow row, bool showSqlText)
    {
        ArgumentNullException.ThrowIfNull(row);

        var rule = row.Rule ?? "";
        var part = rule == AlertRules.NPlusOne ? MaskStatement(row.Part, showSqlText) : row.Part;
        var alert = new AlertState(
            Guid.Empty,
            rule,
            row.Environment,
            new AlertSubject(row.BlockKind, row.BlockName, part),
            AlertSeverity.Advice,
            row.Value ?? 0,
            row.Value ?? 0,
            0,
            TimeSpan.Zero,
            row.Since,
            row.Since,
            null);
        var title = NotificationMessages.Headline(alert);

        if (_rules.TryGetValue(rule, out var words))
        {
            return (title, words.Why, words.Fix, part);
        }

        if (RuleCatalog.Find(rule) is not null)
        {
            var guidance = RuleGuidance.For(rule);

            return (title, guidance.Meaning, guidance.Steps.Count > 0 ? guidance.Steps[0].Text : _open, part);
        }

        return (title, "Its rule's advice level is reached: worth a look when there is time.", _open, part);
    }

    /// <summary>
    /// The title, why, and fix of an N+1 finding, its statement masked when the person's teams hide it.
    /// </summary>
    /// <param name="row">The finding's row.</param>
    /// <param name="showSqlText">Whether the person's teams show SQL text.</param>
    /// <returns>The words.</returns>
    public static (string Title, string Why, string Fix) NPlusOne(AdviceRow row, bool showSqlText)
    {
        ArgumentNullException.ThrowIfNull(row);

        var calls = (int)(row.Value ?? 0);
        var statement = SensitiveData.Text(row.Statement ?? "", showSqlText);

        return (
            string.Create(
                CultureInfo.InvariantCulture,
                $"{row.Part} runs one statement {calls} {(calls == 1 ? "time" : "times")} in a request"),
            $"{NPlusOneWhy} The statement: {statement}",
            NPlusOneFix);
    }

    /// <summary>Where an advice alert opens: its own page.</summary>
    /// <param name="row">The alert's row; its ID is <c>Alert:</c> and the alert's ID.</param>
    /// <returns>The app path.</returns>
    public static string AlertLink(AdviceRow row)
    {
        ArgumentNullException.ThrowIfNull(row);

        return $"/alerts/{row.Id[(AdviceSources.Alert.Length + 1)..]}";
    }

    /// <summary>Where an N+1 finding opens: its route's page under its service (ADR 0058).</summary>
    /// <param name="row">The finding's row.</param>
    /// <returns>The app path, such as <c>/services/shop-api/routes/GET%20%2Forders</c>.</returns>
    public static string RouteLink(AdviceRow row)
    {
        ArgumentNullException.ThrowIfNull(row);

        var route = row.Method is { Length: > 0 } method ? $"{method} {row.Route}" : row.Route ?? "";

        return $"/services/{Uri.EscapeDataString(row.BlockName)}/routes/{Uri.EscapeDataString(route)}";
    }

    // An N+1 alert's part is its route and statement; the statement is hidden when the person's teams hide SQL text.
    private static string? MaskStatement(string? part, bool showSqlText)
    {
        if (showSqlText || part is null)
        {
            return part;
        }

        var at = part.IndexOf(_partSeparator, StringComparison.Ordinal);

        return at < 0
            ? part
            : string.Concat(part.AsSpan(0, at + _partSeparator.Length), SensitiveData.Hidden);
    }
}
