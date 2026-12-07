using Veyra.Alerting.Alerts;
using Veyra.Alerting.Catalog;
using Veyra.Core.Settings;

namespace Veyra.Alerting;

/// <summary>
/// What <see cref="AlertingOptions"/> must meet, at startup and before the Settings screen saves a change. Each message
/// names the field to fix, so the screen can show it there (ADR 0017).
/// </summary>
public sealed class AlertingOptionsRules : OptionsRules<AlertingOptions>
{
    private const string _prefix = "Veyra:Alerting:";

    /// <inheritdoc />
    protected override IEnumerable<(bool Holds, string Message)> Rules(AlertingOptions options)
    {
        ArgumentNullException.ThrowIfNull(options);

        yield return (options.EvaluationInterval > TimeSpan.Zero, _prefix + "EvaluationInterval must be positive.");
        yield return (options.HistoryDays >= 1, _prefix + "HistoryDays must be at least 1.");
        yield return (
            options.MaxLogRules is >= 1 and <= 1000,
            _prefix + "MaxLogRules must be between 1 and 1000.");
        yield return (
            string.IsNullOrWhiteSpace(options.PublicUrl)
                || (Uri.TryCreate(options.PublicUrl, UriKind.Absolute, out var url)
                    && (url.Scheme == Uri.UriSchemeHttps || url.Scheme == Uri.UriSchemeHttp)),
            _prefix + "PublicUrl must be a full http or https address, for example https://veyra.example.com.");

        var errorRate = options.ErrorRate;
        yield return (errorRate.Window > TimeSpan.Zero, _prefix + "ErrorRate:Window must be positive.");
        yield return (errorRate.MinimumRecords >= 1, _prefix + "ErrorRate:MinimumRecords must be at least 1.");
        yield return (errorRate.WarningRatio > 0, _prefix + "ErrorRate:WarningRatio must be above 0 %.");
        yield return (
            errorRate.CriticalRatio >= errorRate.WarningRatio,
            _prefix + "ErrorRate:CriticalRatio must not be below the warning level.");
        yield return (errorRate.CriticalRatio <= 1, _prefix + "ErrorRate:CriticalRatio must not be above 100 %.");

        var diskSpace = options.DiskSpace;
        yield return (diskSpace.WarningRatio > 0, _prefix + "DiskSpace:WarningRatio must be above 0 %.");
        yield return (
            diskSpace.CriticalRatio >= diskSpace.WarningRatio,
            _prefix + "DiskSpace:CriticalRatio must not be below the warning level.");
        yield return (diskSpace.CriticalRatio <= 1, _prefix + "DiskSpace:CriticalRatio must not be above 100 %.");
        yield return (
            diskSpace.ClearMargin >= 0 && diskSpace.ClearMargin < diskSpace.WarningRatio,
            _prefix + "DiskSpace:ClearMargin must be at least 0 and below the warning level.");

        var diskFilling = options.DiskFilling;
        yield return (diskFilling.CriticalDays > 0, _prefix + "DiskFilling:CriticalDays must be above 0.");
        yield return (
            diskFilling.CriticalDays <= diskFilling.WarningDays,
            _prefix + "DiskFilling:CriticalDays must not be more than the warning level.");
        yield return (
            diskFilling.WarningDays <= diskFilling.AdviceDays,
            _prefix + "DiskFilling:WarningDays must not be more than the advice level.");
        yield return (diskFilling.ClearFactor >= 1, _prefix + "DiskFilling:ClearFactor must be 1 or more.");

        var certificate = options.CertificateExpiry;
        yield return (
            certificate.CriticalDays is >= 0 and <= 90,
            _prefix + "CertificateExpiry:CriticalDays must be between 0 and 90.");
        yield return (
            certificate.WarningDays >= certificate.CriticalDays && certificate.WarningDays <= 90,
            _prefix + "CertificateExpiry:WarningDays must be at least the critical level and at most 90.");
        yield return (
            certificate.AdviceDays >= certificate.WarningDays && certificate.AdviceDays <= 90,
            _prefix + "CertificateExpiry:AdviceDays must be at least the warning level and at most 90.");

        var latency = options.Latency;
        yield return (latency.WarningSeconds > 0, _prefix + "Latency:WarningSeconds must be above 0.");
        yield return (
            latency.CriticalSeconds >= latency.WarningSeconds,
            _prefix + "Latency:CriticalSeconds must not be below the warning level.");
        yield return (
            latency.ClearFactor is > 0 and <= 1,
            _prefix + "Latency:ClearFactor must be above 0 and at most 100 %.");
        yield return (latency.MinimumRequests >= 1, _prefix + "Latency:MinimumRequests must be at least 1.");

        var restarts = options.ContainerRestarts;
        yield return (
            restarts.WarningRestarts >= 1,
            _prefix + "ContainerRestarts:WarningRestarts must be at least 1.");
        yield return (
            restarts.CriticalRestarts >= restarts.WarningRestarts,
            _prefix + "ContainerRestarts:CriticalRestarts must not be below the warning level.");

        var memory = options.ContainerMemory;
        yield return (memory.WarningRatio > 0, _prefix + "ContainerMemory:WarningRatio must be above 0 %.");
        yield return (
            memory.CriticalRatio >= memory.WarningRatio,
            _prefix + "ContainerMemory:CriticalRatio must not be below the warning level.");
        yield return (memory.CriticalRatio <= 1, _prefix + "ContainerMemory:CriticalRatio must not be above 100 %.");
        yield return (
            memory.ClearMargin >= 0 && memory.ClearMargin < memory.WarningRatio,
            _prefix + "ContainerMemory:ClearMargin must be at least 0 and below the warning level.");

        var blocking = options.DatabaseBlocking;
        yield return (
            blocking.WarningSessions >= 1,
            _prefix + "DatabaseBlocking:WarningSessions must be at least 1.");
        yield return (
            blocking.CriticalSessions >= blocking.WarningSessions,
            _prefix + "DatabaseBlocking:CriticalSessions must not be below the warning level.");

        var deadlocks = options.DatabaseDeadlocks;
        yield return (
            deadlocks.WarningDeadlocks >= 1,
            _prefix + "DatabaseDeadlocks:WarningDeadlocks must be at least 1.");

        var longQuery = options.DatabaseLongQuery;
        yield return (
            longQuery.AdviceMinutes > 0,
            _prefix + "DatabaseLongQuery:AdviceMinutes must be above 0.");
        yield return (
            longQuery.WarningMinutes >= longQuery.AdviceMinutes,
            _prefix + "DatabaseLongQuery:WarningMinutes must not be below the advice level.");

        var backupAge = options.DatabaseBackupAge;
        yield return (
            backupAge.WarningHours > 0,
            _prefix + "DatabaseBackupAge:WarningHours must be above 0.");
        yield return (
            backupAge.CriticalHours >= backupAge.WarningHours,
            _prefix + "DatabaseBackupAge:CriticalHours must not be below the warning level.");

        var connections = options.DatabaseConnections;
        yield return (
            connections.WarningRatio > 0,
            _prefix + "DatabaseConnections:WarningRatio must be above 0 %.");
        yield return (
            connections.CriticalRatio >= connections.WarningRatio,
            _prefix + "DatabaseConnections:CriticalRatio must not be below the warning level.");
        yield return (
            connections.CriticalRatio <= 1,
            _prefix + "DatabaseConnections:CriticalRatio must not be above 100 %.");
        yield return (
            connections.ClearMargin >= 0 && connections.ClearMargin < connections.WarningRatio,
            _prefix + "DatabaseConnections:ClearMargin must be at least 0 and below the warning level.");

        var wraparound = options.DatabaseWraparound;
        yield return (
            wraparound.WarningRatio > 0,
            _prefix + "DatabaseWraparound:WarningRatio must be above 0 %.");
        yield return (
            wraparound.CriticalRatio >= wraparound.WarningRatio,
            _prefix + "DatabaseWraparound:CriticalRatio must not be below the warning level.");
        yield return (
            wraparound.CriticalRatio <= 1,
            _prefix + "DatabaseWraparound:CriticalRatio must not be above 100 %.");
        yield return (
            wraparound.ClearRatio >= 0 && wraparound.ClearRatio <= wraparound.WarningRatio,
            _prefix + "DatabaseWraparound:ClearRatio must be at least 0 and not above the warning level.");

        foreach (var rule in RuleCatalog.All)
        {
            var (warning, critical) = RuleCatalog.Levels(rule, options);
            var key = $"{_prefix}{RuleCatalog.Section}:{rule.Setting}";

            yield return (critical >= 0 && warning is null or >= 0, key + " levels must not be below 0.");
            yield return (
                warning is null || (rule.LowerIsWorse ? critical <= warning : critical >= warning),
                key + (rule.LowerIsWorse
                    ? ":Critical must not be above the warning level."
                    : ":Critical must not be below the warning level."));
        }

        yield return (
            options.Incidents.GroupingMinutes >= 1,
            _prefix + "Incidents:GroupingMinutes must be at least 1.");
        yield return (
            options.Incidents.QuietMinutes is >= 0 and <= 60,
            _prefix + "Incidents:QuietMinutes must be from 0 to 60.");

        // A runbook opens in the browser of whoever views the incident, so only web addresses are links.
        foreach (var (rule, link) in options.Runbooks)
        {
            var key = $"{_prefix}Runbooks:{rule}";

            yield return (AlertRules.All.Contains(rule), key + " names no rule.");
            yield return (
                string.IsNullOrWhiteSpace(link)
                    || (Uri.TryCreate(link.Trim(), UriKind.Absolute, out var runbook)
                        && (runbook.Scheme == Uri.UriSchemeHttps || runbook.Scheme == Uri.UriSchemeHttp)),
                key + " must be a full http or https address, for example https://wiki.example.com/runbooks/disk.");
        }

        var notifications = options.Notifications;
        yield return (
            notifications.DispatchInterval > TimeSpan.Zero,
            _prefix + "Notifications:DispatchInterval must be positive.");
        yield return (
            notifications.SendTimeout > TimeSpan.Zero,
            _prefix + "Notifications:SendTimeout must be positive.");
        yield return (notifications.BatchSize >= 1, _prefix + "Notifications:BatchSize must be at least 1.");

        var digest = options.Digest;
        yield return (Enum.IsDefined(digest.Day), _prefix + "Digest:Day must be a day of the week.");
        yield return (digest.Hour is >= 0 and <= 23, _prefix + "Digest:Hour must be from 0 to 23.");
        yield return (
            digest.HasKnownZone(),
            _prefix + "Digest:TimeZone must be UTC or an IANA time zone, such as Europe/Berlin.");
        yield return (
            notifications.Smtp.Port is >= 1 and <= 65535,
            _prefix + "Notifications:Smtp:Port must be between 1 and 65535.");
        yield return (
            !notifications.Smtp.IsConfigured || MimeKit.MailboxAddress.TryParse(notifications.Smtp.From, out _),
            _prefix + "Notifications:Smtp:From must be the sender's email address when a server is set "
            + "(VEYRA_SMTP_FROM).");
    }
}
