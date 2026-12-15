using System.Globalization;
using System.Runtime.ExceptionServices;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using Veyra.Core.Audit;

namespace Veyra.Storage.Audit;

/// <summary>
/// Keeps the audit trail (VEY-100, ADR 0041): every hour its month partitions ahead of the clock and its retention,
/// recording a change of the retention in the trail; once a day, after 03:00 UTC, the check of the whole chain.
/// </summary>
/// <param name="store">The audit trail.</param>
/// <param name="options">The retention, read on every run.</param>
/// <param name="clock">The clock behind the hourly timer and the daily check.</param>
/// <param name="logger">Receives failures and broken chains.</param>
internal sealed partial class AuditMaintenance(
    AuditStore store,
    IOptionsMonitor<StorageOptions> options,
    TimeProvider clock,
    ILogger<AuditMaintenance> logger) : BackgroundService
{
    private static readonly TimeSpan _interval = TimeSpan.FromHours(1);

    // The hour of the day, in UTC, from which the day's check runs.
    private const int _checkHour = 3;

    private DateOnly? _checked;

    /// <summary>Runs one round: partitions, retention, and the day's check when it is due.</summary>
    /// <remarks>
    /// The day's check runs even when the partitions or the retention failed (VEY-247): the check is what tells an
    /// Admin the trail was tampered with, so a stuck partition must not silence it. The failure is thrown after it.
    /// </remarks>
    /// <param name="cancellationToken">Cancels the round.</param>
    /// <returns>A task that completes when the round is done.</returns>
    public async Task RunOnceAsync(CancellationToken cancellationToken)
    {
        ExceptionDispatchInfo? failure = null;

        try
        {
            await KeepAsync(cancellationToken);
        }
        catch (Exception exception) when (exception is not OperationCanceledException)
        {
            failure = ExceptionDispatchInfo.Capture(exception);
        }

        await CheckWhenDueAsync(cancellationToken);

        failure?.Throw();
    }

    private async Task KeepAsync(CancellationToken cancellationToken)
    {
        foreach (var month in await store.EnsurePartitionsAsync(cancellationToken))
        {
            LogMonthStaysInDefault(month);
        }

        var days = Math.Max(options.CurrentValue.AuditRetentionDays, AuditStore.MinimumRetentionDays);
        var applied = await store.AppliedRetentionAsync(cancellationToken);

        if (applied != days)
        {
            await store.WriteAsync([RetentionChanged(applied, days)], cancellationToken);
            await store.KeepRetentionAsync(days, cancellationToken);
        }

        await store.ApplyRetentionAsync(days, cancellationToken);
    }

    private async Task CheckWhenDueAsync(CancellationToken cancellationToken)
    {
        var now = clock.GetUtcNow().UtcDateTime;
        var today = DateOnly.FromDateTime(now);

        if (now.Hour >= _checkHour && _checked != today)
        {
            var check = await store.CheckAsync(cancellationToken);
            _checked = today;

            if (!check.Intact)
            {
                LogBroken(check.FirstBad);
            }
        }
    }

    /// <summary>Runs a round now and then every hour until Veyra stops.</summary>
    /// <param name="stoppingToken">Signals that Veyra is stopping.</param>
    /// <returns>A task that completes when Veyra stops.</returns>
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using var timer = new PeriodicTimer(_interval, clock);

        do
        {
            try
            {
                await RunOnceAsync(stoppingToken);
            }
            catch (Exception exception) when (exception is not OperationCanceledException)
            {
                // A short database outage must not stop maintenance for good; the next run tries again.
                LogFailed(exception);
            }
        }
        while (await timer.WaitForNextTickAsync(stoppingToken));
    }

    private AuditRecord RetentionChanged(int? from, int to)
    {
        var text = from is { } before
            ? string.Create(CultureInfo.InvariantCulture, $"The audit trail is now kept {to} days, not {before}.")
            : string.Create(CultureInfo.InvariantCulture, $"The audit trail is kept {to} days.");

        return new AuditRecord(
            clock.GetUtcNow(),
            VeyraAudit.Service,
            null,
            VeyraAudit.Retention,
            null,
            "audit trail",
            "success",
            text,
            null,
            null,
            new Dictionary<string, string>
            {
                ["audit.retention_days"] = to.ToString(CultureInfo.InvariantCulture),
            },
            new Dictionary<string, string> { ["service.name"] = VeyraAudit.Service });
    }

    [LoggerMessage(
        Level = LogLevel.Warning,
        Message = "Audit partition for {Month} not created: the default partition already holds records of that month")]
    private partial void LogMonthStaysInDefault(DateOnly month);

    [LoggerMessage(Level = LogLevel.Error, Message = "Audit trail maintenance failed; retrying in an hour")]
    private partial void LogFailed(Exception exception);

    [LoggerMessage(
        Level = LogLevel.Critical,
        Message = "The audit trail's hash chain is broken from record {Sequence}: a record was changed or removed")]
    private partial void LogBroken(long? sequence);
}
