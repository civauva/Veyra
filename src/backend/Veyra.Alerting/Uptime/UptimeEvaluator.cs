using Microsoft.Extensions.Options;
using Veyra.Alerting.Alerts;
using Veyra.Core.Alerts;
using Veyra.Core.Uptime;

namespace Veyra.Alerting.Uptime;

/// <summary>
/// Runs the uptime rules over every check (ADR 0049): opens, keeps, or resolves each check's down alert and its
/// certificate alert. A check deleted or switched off resolves both.
/// </summary>
/// <param name="store">Where alerts are kept.</param>
/// <param name="transitions">Applies the rules' verdicts to the alerts.</param>
/// <param name="options">The Alerting settings with the rules' switches and levels.</param>
/// <param name="clock">The clock that decides what now is.</param>
/// <param name="checks">The checks, from the Uptime module; without it the rules have nothing to judge.</param>
internal sealed class UptimeEvaluator(
    AlertStore store,
    AlertTransitions transitions,
    IOptionsMonitor<AlertingOptions> options,
    TimeProvider clock,
    IUptimeHealth? checks = null)
{
    /// <summary>Evaluates both rules as of now.</summary>
    /// <param name="cancellationToken">Cancels the evaluation.</param>
    /// <returns>A task that completes when every alert is up to date.</returns>
    public async Task EvaluateAsync(CancellationToken cancellationToken)
    {
        var settings = options.CurrentValue;

        if (checks is null || (!settings.UptimeDown.Enabled && !settings.CertificateExpiry.Enabled))
        {
            return;
        }

        var now = clock.GetUtcNow();
        var all = await checks.ListAsync(cancellationToken);

        if (settings.UptimeDown.Enabled)
        {
            await ApplyAsync(
                AlertRules.UptimeDown,
                all,
                check => (UptimeAlertRules.Down(check), UptimeAlertRules.DownSeconds(check, now), 0),
                UptimeAlertRules.DownWindow,
                now,
                cancellationToken);
        }

        if (settings.CertificateExpiry.Enabled)
        {
            var levels = settings.CertificateExpiry;

            await ApplyAsync(
                AlertRules.CertificateExpiry,
                all,
                check =>
                {
                    var days = UptimeAlertRules.DaysLeft(check, now);
                    var severity = UptimeAlertRules.Certificate(days, levels);
                    var threshold = severity switch
                    {
                        AlertSeverity.Critical => levels.CriticalDays,
                        AlertSeverity.Warning => levels.WarningDays,
                        _ => levels.AdviceDays,
                    };

                    return (severity, days, threshold);
                },
                UptimeAlertRules.CertificateWindow,
                now,
                cancellationToken);
        }
    }

    private async Task ApplyAsync(
        string rule,
        IReadOnlyList<CheckHealth> all,
        Func<CheckHealth, (AlertSeverity? Severity, double? Value, double Threshold)> judge,
        TimeSpan window,
        DateTimeOffset now,
        CancellationToken cancellationToken)
    {
        var open = (await store.ListOpenAsync(rule, cancellationToken))
            .Where(alert => alert.Subject.Kind == AlertBlockKind.Check)
            .ToDictionary(alert => (alert.Environment, alert.Subject.Name));
        var judged = new HashSet<(string?, string)>();

        foreach (var check in all)
        {
            var key = ((string?)check.Environment, check.Name);
            var (severity, value, threshold) = judge(check);

            judged.Add(key);

            if (severity is null && !open.ContainsKey(key))
            {
                continue;
            }

            // A resolution keeps the last measurement, so "up again after 12 minutes down" tells the outage.
            var verdict = new RuleVerdict(
                rule,
                check.Environment,
                AlertSubject.Check(check.Name),
                severity,
                severity is null && rule == AlertRules.UptimeDown ? null : value,
                threshold,
                window);

            await transitions.ApplyAsync(verdict, open.GetValueOrDefault(key), now, cancellationToken);
        }

        // A check deleted while its alert was open resolves it.
        foreach (var (key, alert) in open.Where(pair => !judged.Contains(pair.Key)))
        {
            var verdict = new RuleVerdict(rule, key.Environment, alert.Subject, null, null, 0, window);

            await transitions.ApplyAsync(verdict, alert, now, cancellationToken);
        }
    }
}
