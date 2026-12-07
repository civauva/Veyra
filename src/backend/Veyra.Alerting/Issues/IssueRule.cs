using Veyra.Core.Alerts;

namespace Veyra.Alerting.Issues;

/// <summary>
/// Decides whether an issue raises an alert (VEY-98, ADR 0036): a warning for an issue first seen in the last day, and
/// for one that came back in the last day after it was resolved. Pure logic, tested without a database.
/// </summary>
internal static class IssueRule
{
    /// <summary>How long an issue stays new, or a regression, and its alert open.</summary>
    public static readonly TimeSpan Window = TimeSpan.FromHours(24);

    /// <summary>Returns the level an issue's alert should have now.</summary>
    /// <param name="issue">The issue.</param>
    /// <param name="now">The time now.</param>
    /// <returns>
    /// A warning for a new issue or a regression, or <see langword="null"/> for neither. Both are warnings (ADR 0061):
    /// an error that is new needs a look within a day, and how bad it is shows in the error rate's own alert.
    /// </returns>
    public static AlertSeverity? Judge(Issue issue, DateTimeOffset now) =>
        Measure(issue, now) > 0 ? AlertSeverity.Warning : null;

    /// <summary>Returns the measurement an issue's alert records: what makes it worth an alert.</summary>
    /// <param name="issue">The issue.</param>
    /// <param name="now">The time now.</param>
    /// <returns>2 for a regression in the last day, 1 for an issue first seen in it, 0 for neither.</returns>
    public static double Measure(Issue issue, DateTimeOffset now)
    {
        ArgumentNullException.ThrowIfNull(issue);

        if (issue.State != IssueState.Open)
        {
            return 0;
        }

        if (issue.RegressedAt is { } regressed && now - regressed < Window)
        {
            return 2;
        }

        return now - issue.FirstSeen < Window ? 1 : 0;
    }

    /// <summary>The part of the service an issue's alert is about: its number and its exception's type.</summary>
    /// <param name="issue">The issue.</param>
    /// <returns>Such as <c>#42 TimeoutException</c>.</returns>
    public static string Part(Issue issue)
    {
        ArgumentNullException.ThrowIfNull(issue);

        return $"#{issue.Id} {issue.Type.Split('.')[^1]}";
    }
}
