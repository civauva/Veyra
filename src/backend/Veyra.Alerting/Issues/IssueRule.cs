using Veyra.Core.Alerts;

namespace Veyra.Alerting.Issues;

/// <summary>
/// Decides whether an issue raises an alert (VEY-98, ADR 0036): a caution for an issue first seen in the last day, a
/// warning for one that came back in the last day after it was resolved. Pure logic, tested without a database.
/// </summary>
internal static class IssueRule
{
    /// <summary>How long an issue stays new, or a regression, and its alert open.</summary>
    public static readonly TimeSpan Window = TimeSpan.FromHours(24);

    /// <summary>Returns the severity an issue's alert should have now.</summary>
    /// <param name="issue">The issue.</param>
    /// <param name="now">The time now.</param>
    /// <returns>A warning for a regression, a caution for a new issue, or <see langword="null"/> for neither.</returns>
    public static AlertSeverity? Judge(Issue issue, DateTimeOffset now)
    {
        ArgumentNullException.ThrowIfNull(issue);

        if (issue.State != IssueState.Open)
        {
            return null;
        }

        if (issue.RegressedAt is { } regressed && now - regressed < Window)
        {
            return AlertSeverity.Warning;
        }

        return now - issue.FirstSeen < Window ? AlertSeverity.Caution : null;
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
