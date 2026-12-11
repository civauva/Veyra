using System.Globalization;
using System.Text;
using Veyra.Alerting.Issues;
using Veyra.Alerting.Notifications;
using Veyra.Core.Alerts;
using Veyra.Core.Jobs;
using Veyra.Core.Metrics.Health;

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

        if (facts.Speed is { } speed)
        {
            AppendSpeed(body, speed, week, publicUrl);
        }

        if (facts.Jobs is { } jobs)
        {
            AppendJobs(body, jobs, week, publicUrl);
        }

        if (facts.LateJobs is { Count: > 0 } late)
        {
            AppendLateJobs(body, late, facts.Jobs is null, week, publicUrl);
        }

        if (facts.Infrastructure is { } infrastructure)
        {
            AppendInfrastructure(body, infrastructure, week, publicUrl);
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
            var criticals = count.Criticals > 0 ? $" ({Count(count.Criticals, "critical")})" : string.Empty;

            body.Append(_words, $"{count.Environment ?? "No environment"}: {Count(count.Raised, "alert")} raised")
                .Append(_words, $"{criticals}, {count.Resolved:N0} resolved.\n");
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

    // The slowest services by p95 with the week before, each linking to its page; then the N+1s that began or came
    // back (VEY-123).
    private static void AppendSpeed(StringBuilder body, DigestSpeed speed, DigestWeek week, Uri? publicUrl)
    {
        body.Append("\nSpeed\n");

        if (speed.Slowest.Count == 0 && speed.NPlusOnes.Found == 0)
        {
            body.Append("No service answered requests, and no N+1 began.\n");

            return;
        }

        if (speed.Slowest.Count > 0)
        {
            body.Append("Slowest services by p95:\n");
        }

        foreach (var service in speed.Slowest)
        {
            var where = service.Environment is { } environment ? $" ({environment})" : string.Empty;
            var before = service.PreviousP95Milliseconds is { } previous
                ? $", {Duration(previous)} the week before"
                : string.Empty;
            var link = Link(publicUrl, $"metrics/services/{Uri.EscapeDataString(service.Service)}", week);

            body.Append(_words, $"- {service.Service}{where}: {Duration(service.P95Milliseconds)}{before}, ")
                .Append(Count((int)Math.Min(service.Requests, int.MaxValue), "request"))
                .Append(link is null ? ".\n" : $": {link}\n");

            if (service.SlowestRoute is { } route)
            {
                AppendRoute(body, service.Service, route, week, publicUrl);
            }
        }

        if (speed.NPlusOnes.Found > 0)
        {
            body.Append(_words, $"{(speed.NPlusOnes.Found == 1 ? "1 N+1" : $"{speed.NPlusOnes.Found:N0} N+1s")} ")
                .Append("began or came back:\n");
        }

        foreach (var finding in speed.NPlusOnes.Busiest)
        {
            var route = finding.Method is { } method ? $"{method} {finding.Route}" : finding.Route;
            var where = finding.Environment is { } environment ? $" ({environment})" : string.Empty;

            body.Append(_words, $"- {finding.Service} {route}{where}: {finding.Statement} ran ")
                .Append(_words, $"{finding.MostCalls:N0} times in one request.\n");
        }
    }

    // The disks nearly full or filling, and the databases whose last full backup is old, at the week's end (VEY-123).
    private static void AppendInfrastructure(
        StringBuilder body,
        DigestInfrastructure infrastructure,
        DigestWeek week,
        Uri? publicUrl)
    {
        body.Append("\nHosts and databases\n");

        if (infrastructure.Disks.Count == 0 && infrastructure.Backups.Count == 0)
        {
            body.Append("Every disk has room, and every database has a full backup from the last day.\n");
        }

        foreach (var disk in infrastructure.Disks)
        {
            var full = disk.DaysUntilFull is { } days
                ? $", full in {Count((int)Math.Max(1, Math.Round(days, MidpointRounding.AwayFromZero)), "day")}"
                : string.Empty;

            body.Append(_words, $"- {disk.Host} {disk.Mountpoint}: {disk.Ratio * 100:0}% full{full}.\n");
        }

        foreach (var backup in infrastructure.Backups)
        {
            body.Append(_words, $"- {backup.Server} {backup.Database}: last full backup ")
                .Append(_words, $"{Age(TimeSpan.FromSeconds(backup.AgeSeconds))} ago.\n");
        }

        AppendWaits(body, infrastructure.Waits, week, publicUrl);
    }

    // What each database server waited on most over the week, idle background waits left out, each linking to its
    // Waits on the week (VEY-123): where a slow week's time went.
    private static void AppendWaits(
        StringBuilder body,
        IReadOnlyList<DatabaseWaits> waits,
        DigestWeek week,
        Uri? publicUrl)
    {
        if (waits.Count == 0)
        {
            return;
        }

        body.Append("Waited on most:\n");

        foreach (var server in waits)
        {
            var where = server.Environment is { } environment ? $" ({environment})" : string.Empty;
            var types = string.Join(
                ", ",
                server.Top.Select(wait => $"{wait.Words} ({wait.Type}) {WaitTime(wait.Seconds)}"));
            var link = ServerLink(publicUrl, server.Server, "waits", week)?.AbsoluteUri;

            body.Append(_words, $"- {server.Server.Server}{where}: {WaitTime(server.Seconds)} in all")
                .Append(types.Length > 0 ? $", mostly {types}" : string.Empty)
                .Append(link is null ? ".\n" : $": {link}\n");
        }
    }

    // A slow service's slowest route under its line, linking to the route's page on the week (VEY-123).
    private static void AppendRoute(
        StringBuilder body,
        string service,
        DigestRoute route,
        DigestWeek week,
        Uri? publicUrl)
    {
        var key = route.Method is { } method ? $"{method} {route.Route}" : route.Route;
        var link = Link(
            publicUrl,
            $"services/{Uri.EscapeDataString(service)}/routes/{Uri.EscapeDataString(key)}",
            week);

        body.Append(_words, $"  slowest route {key}: {Duration(route.P95Milliseconds)}, ")
            .Append(Count((int)Math.Min(route.Requests, int.MaxValue), "request"))
            .Append(link is null ? ".\n" : $": {link.AbsoluteUri}\n");
    }

    // The SQL Agent jobs that were late in the week, ten at most, each linking to its server's Jobs (VEY-123). With the
    // Jobs part's runs switched off, they stand under their own heading.
    private static void AppendLateJobs(
        StringBuilder body,
        IReadOnlyList<LateAgentJob> late,
        bool alone,
        DigestWeek week,
        Uri? publicUrl)
    {
        if (alone)
        {
            body.Append("\nJob runs\n");
        }

        body.Append(late.Count == 1
                ? "1 SQL Agent job ran late, 15 minutes or more past its schedule:\n"
                : string.Create(_words, $"{late.Count:N0} SQL Agent jobs ran late, 15 minutes or more past their schedule:\n"));

        // Its server's Jobs shows the jobs as they stand now, so the link carries no week.
        foreach (var job in late.Take(MaxJobs))
        {
            var where = job.Environment is { } environment ? $" ({environment})" : string.Empty;
            var link = ServerLink(publicUrl, job.Server, "jobs", null)?.AbsoluteUri;

            body.Append(_words, $"- {job.Job} on {job.Server.Server}{where}")
                .Append(link is null ? ".\n" : $": {link}\n");
        }

        if (late.Count > MaxJobs)
        {
            var rest = late.Count - MaxJobs;

            body.Append(rest == 1
                ? "1 more SQL Agent job ran late.\n"
                : string.Create(_words, $"{rest:N0} more SQL Agent jobs ran late.\n"));
        }
    }

    // A database server's area, such as its Waits, on the week when the area takes one. Written with AbsoluteUri, which
    // keeps a space or a named instance's backslash escaped.
    private static Uri? ServerLink(Uri? publicUrl, Veyra.Core.Telemetry.TelemetryBlock server, string area, DigestWeek? week) =>
        Link(
            publicUrl,
            $"databases/{Uri.EscapeDataString(server.Engine ?? "")}/{Uri.EscapeDataString(server.Server ?? "")}/{area}",
            week);

    // Time waited, in the largest unit that reads well: seconds, minutes, then hours.
    private static string WaitTime(double seconds) => seconds switch
    {
        < 60 => string.Create(_words, $"{seconds:0} s"),
        < 3_600 => string.Create(_words, $"{seconds / 60:0} min"),
        _ => string.Create(_words, $"{seconds / 3_600:0.#} h"),
    };

    // A request's time: milliseconds below a second, then seconds.
    private static string Duration(double milliseconds) => milliseconds < 1_000
        ? string.Create(_words, $"{milliseconds:0} ms")
        : string.Create(_words, $"{milliseconds / 1_000:0.#} s");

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
