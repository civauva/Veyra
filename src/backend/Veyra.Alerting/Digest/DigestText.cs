using System.Globalization;
using System.Text;
using Veyra.Alerting.Issues;
using Veyra.Alerting.Notifications;
using Veyra.Core.Alerts;
using Veyra.Core.Jobs;

namespace Veyra.Alerting.Digest;

/// <summary>
/// The weekly digest's words (ADR 0037): a subject that says how the week went, and a body of short sections, each
/// line linking into Veyra with the week as the time range.
/// </summary>
internal static class DigestText
{
    /// <summary>The most jobs with failures that are named one by one; the rest are counted.</summary>
    public const int MaxJobs = 10;

    /// <summary>The most issues that are named one by one; the rest are counted.</summary>
    public const int MaxIssues = 5;

    private static readonly CultureInfo _words = CultureInfo.InvariantCulture;

    /// <summary>Writes the digest of a week.</summary>
    /// <param name="facts">What Veyra counted over the week.</param>
    /// <param name="publicUrl">Veyra's address, ending in a slash; <see langword="null"/> when it is not set.</param>
    /// <param name="zone">The zone whose clock the times are told in.</param>
    /// <returns>The subject and the body.</returns>
    public static WeeklyDigest Compose(DigestFacts facts, Uri? publicUrl, TimeZoneInfo zone)
    {
        ArgumentNullException.ThrowIfNull(facts);
        ArgumentNullException.ThrowIfNull(zone);

        var week = facts.Week;
        var body = new StringBuilder();

        body.Append(_words, $"Veyra's week from {Moment(week.From, zone)} to {Moment(week.To, zone)}")
            .Append(_words, $" ({ZoneName(zone)}).\n");

        if (facts.Alerts is { } alerts)
        {
            AppendAlerts(body, alerts, facts.LongestOpen, week, publicUrl, zone);
        }

        if (facts.Issues is { } issues)
        {
            AppendIssues(body, issues, week, publicUrl);
        }

        if (facts.Jobs is { } jobs)
        {
            AppendJobs(body, jobs, week, publicUrl);
        }

        if (facts.Usage is { } usage)
        {
            AppendUsage(body, usage);
        }

        body.Append("\n--\n");

        if (publicUrl is null)
        {
            body.Append("Set Veyra's address on Settings, under Notifications and email, to get links.\n");
        }

        body.Append("This digest goes to the email channels that receive it. Admins choose them on the Notifications ")
            .Append("screen, and its day, hour, and content on Settings, under Notifications and email.\n");

        return new WeeklyDigest(week, Subject(facts), body.ToString());
    }

    // How the week went, in a few words after its dates.
    private static string Subject(DigestFacts facts)
    {
        var parts = new List<string>();
        var raised = facts.Alerts?.Sum(count => count.Raised) ?? 0;
        var failing = facts.Jobs?.Count(job => job.Failed > 0) ?? 0;

        if (raised > 0)
        {
            parts.Add(Count(raised, "alert") + " raised");
        }
        else if (facts.Alerts is not null && facts.LongestOpen.Count > 0)
        {
            parts.Add(Count(facts.LongestOpen.Count, "alert") + " still open");
        }

        if (facts.Issues is { New: > 0 } issues)
        {
            parts.Add(Count(issues.New, "new issue"));
        }

        if (failing > 0)
        {
            parts.Add(Count(failing, "job") + " failing");
        }

        var week = facts.Week;
        var dates = string.Create(_words, $"{week.From:d MMM} to {week.To:d MMM yyyy}");

        return $"Weekly digest, {dates}: {(parts.Count == 0 ? "a quiet week" : string.Join(", ", parts))}";
    }

    private static void AppendAlerts(
        StringBuilder body,
        IReadOnlyList<DigestAlertCount> alerts,
        IReadOnlyList<AlertState> open,
        DigestWeek week,
        Uri? publicUrl,
        TimeZoneInfo zone)
    {
        body.Append("\nAlerts\n");

        if (alerts.Count == 0 && open.Count == 0)
        {
            body.Append("No alert was raised, and none is open.\n");
        }

        foreach (var count in alerts)
        {
            var warnings = count.Warnings > 0 ? $" ({Count(count.Warnings, "warning")})" : string.Empty;

            body.Append(_words, $"{count.Environment ?? "No environment"}: {Count(count.Raised, "alert")} raised")
                .Append(_words, $"{warnings}, {count.Resolved:N0} resolved.\n");
        }

        if (open.Count > 0)
        {
            body.Append("Open longest:\n");
        }

        foreach (var alert in open)
        {
            var where = alert.Environment is { } environment ? $" ({environment})" : string.Empty;
            var link = Link(publicUrl, $"alerts/{alert.Id}", null);

            body.Append(_words, $"- {NotificationMessages.Headline(alert)}{where}, open since ")
                .Append(_words, $"{Moment(alert.OpenedAt, zone)}, {Age(week.To - alert.OpenedAt)}")
                .Append(link is null ? ".\n" : $": {link}\n");
        }

        AppendLink(body, "Every alert of the week", Link(publicUrl, "alerts", week));
    }

    // The issues that began or came back (VEY-123): how many of each, then the busiest, each linking to its page.
    private static void AppendIssues(StringBuilder body, NewAndRegressedIssues issues, DigestWeek week, Uri? publicUrl)
    {
        body.Append("\nIssues\n");

        if (issues.New == 0 && issues.Regressed == 0)
        {
            body.Append("No new issue, and none came back.\n");

            return;
        }

        var parts = new List<string>();

        if (issues.New > 0)
        {
            parts.Add(Count(issues.New, "new issue"));
        }

        if (issues.Regressed > 0)
        {
            parts.Add(issues.Regressed == 1
                ? "1 issue came back after it was resolved"
                : $"{Count(issues.Regressed, "issue")} came back after they were resolved");
        }

        body.Append(string.Join("; ", parts)).Append(".\n");

        foreach (var item in issues.Busiest.Take(MaxIssues))
        {
            var issue = item.Issue;
            var type = issue.Type[(issue.Type.LastIndexOf('.') + 1)..];
            var at = issue.Function is { } function ? $", at {function}" : string.Empty;
            var where = issue.Environment.Length > 0 ? $" ({issue.Environment})" : string.Empty;
            var began = issue.FirstSeen >= week.From && issue.FirstSeen < week.To ? "new" : "came back";
            var errors = Count((int)Math.Min(item.InRange, int.MaxValue), "error");
            var link = Link(publicUrl, $"issues/{issue.Id.ToString(_words)}", null);

            body.Append(_words, $"- {type} in {issue.Service}{at}{where}, {began}, {errors}")
                .Append(link is null ? ".\n" : $": {link}\n");
        }

        var rest = issues.New + issues.Regressed - Math.Min(issues.Busiest.Count, MaxIssues);

        if (rest > 0)
        {
            body.Append(_words, $"{Count(rest, "more issue")} began or came back.\n");
        }

        AppendLink(body, "Every issue of the week", Link(publicUrl, "issues", week));
    }

    private static void AppendJobs(StringBuilder body, IReadOnlyList<JobSummary> jobs, DigestWeek week, Uri? publicUrl)
    {
        body.Append("\nJob runs\n");

        if (jobs.Count == 0)
        {
            body.Append("No job ran.\n");

            return;
        }

        var failing = jobs
            .Where(job => job.Failed > 0)
            .OrderByDescending(job => job.Failed)
            .ThenBy(job => job.Job.Name, StringComparer.OrdinalIgnoreCase)
            .ToList();

        foreach (var job in failing.Take(MaxJobs))
        {
            var share = job.Runs == 0 ? 0 : Math.Round(100.0 * job.Succeeded / job.Runs, MidpointRounding.AwayFromZero);

            var link = Link(publicUrl, $"jobs/{JobIds.Encode(job.Job)}", week);

            body.Append(_words, $"{JobName(job.Job)}: {job.Succeeded:N0} of {Count(job.Runs, "run")} succeeded ")
                .Append(_words, $"({share:0}%), {job.Failed:N0} failed")
                .Append(link is null ? ".\n" : $": {link}\n");
        }

        if (failing.Count > MaxJobs)
        {
            body.Append(_words, $"{Count(failing.Count - MaxJobs, "more job")} failed too.\n");
        }

        var fine = jobs.Count - failing.Count;

        if (fine > 0)
        {
            body.Append(_words, $"{Count(fine, failing.Count == 0 ? "job" : "more job")}: every run succeeded.\n");
        }

        AppendLink(body, "Every job of the week", Link(publicUrl, "jobs", week));
    }

    private static void AppendUsage(StringBuilder body, DigestUsage usage)
    {
        body.Append("\nVeyra itself\n");

        var budget = usage.LogBudgetBytes is { } limit ? $" of {Bytes(limit)}" : string.Empty;

        body.Append(_words, $"Logs use {Bytes(usage.LogBytes)}{budget}.\n")
            .Append(_words, $"Received over the week: {Amount(usage.Logs)} log records, {Amount(usage.Spans)} spans, ")
            .Append(_words, $"{Amount(usage.Points)} metric points.\n");
    }

    private static void AppendLink(StringBuilder body, string label, Uri? link)
    {
        if (link is not null)
        {
            body.Append(_words, $"{label}: {link}\n");
        }
    }

    // A screen of Veyra; with a week, the screen opens on it as its time range (ADR 0022).
    private static Uri? Link(Uri? publicUrl, string path, DigestWeek? week)
    {
        if (publicUrl is null)
        {
            return null;
        }

        if (week is null)
        {
            return new Uri(publicUrl, path);
        }

        var from = Uri.EscapeDataString(week.From.UtcDateTime.ToString("yyyy-MM-dd'T'HH:mm:ss.fff'Z'", _words));
        var to = Uri.EscapeDataString(week.To.UtcDateTime.ToString("yyyy-MM-dd'T'HH:mm:ss.fff'Z'", _words));

        return new Uri(publicUrl, $"{path}?from={from}&to={to}");
    }

    // A job by its name and where it runs: "nightly-import on sql-01 (production)".
    private static string JobName(JobKey job)
    {
        var where = job.Block.Server ?? job.Block.Name;
        var environment = job.Environment is { } name ? $" ({name})" : string.Empty;

        return $"{job.Name} on {where}{environment}";
    }

    private static string Moment(DateTimeOffset instant, TimeZoneInfo zone) =>
        TimeZoneInfo.ConvertTime(instant, zone).ToString("ddd d MMM HH:mm", _words);

    private static string ZoneName(TimeZoneInfo zone) => zone == TimeZoneInfo.Utc ? "UTC" : zone.Id;

    private static string Age(TimeSpan open) => open >= TimeSpan.FromDays(1)
        ? Count((int)Math.Round(open.TotalDays, MidpointRounding.AwayFromZero), "day")
        : Count(Math.Max(1, (int)Math.Round(open.TotalHours, MidpointRounding.AwayFromZero)), "hour");

    private static string Count(int count, string noun) =>
        count == 1 ? $"1 {noun}" : string.Create(_words, $"{count:N0} {noun}s");

    private static string Amount(long count) => count switch
    {
        >= 1_000_000_000 => string.Create(_words, $"{count / 1e9:0.#} billion"),
        >= 1_000_000 => string.Create(_words, $"{count / 1e6:0.#} million"),
        _ => count.ToString("N0", _words),
    };

    private static string Bytes(long bytes) => bytes switch
    {
        >= 1L << 30 => string.Create(_words, $"{bytes / (double)(1L << 30):0.#} GB"),
        >= 1L << 20 => string.Create(_words, $"{bytes / (double)(1L << 20):0} MB"),
        _ => string.Create(_words, $"{bytes / 1024.0:0} KB"),
    };
}
