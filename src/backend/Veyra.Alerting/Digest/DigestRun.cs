using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using Veyra.Alerting.Notifications;

namespace Veyra.Alerting.Digest;

/// <summary>
/// One round of the weekly digest (ADR 0037): build and queue the week's digest when it is due and a channel wants
/// it, send the deliveries that are due, and forget digests older than the alert history.
/// </summary>
/// <param name="store">The digests and their deliveries.</param>
/// <param name="builder">Reads the week's facts.</param>
/// <param name="email">Sends the emails.</param>
/// <param name="options">The settings, read on every round.</param>
/// <param name="clock">The current time.</param>
/// <param name="logger">Logs what was queued and what failed.</param>
internal sealed partial class DigestRun(
    DigestStore store,
    DigestBuilder builder,
    EmailSender email,
    IOptionsMonitor<AlertingOptions> options,
    TimeProvider clock,
    ILogger<DigestRun> logger)
{
    /// <summary>Runs one round.</summary>
    /// <param name="cancellationToken">Cancels the round.</param>
    /// <returns>A task that completes when the round is over.</returns>
    public async Task RunAsync(CancellationToken cancellationToken)
    {
        var settings = options.CurrentValue;
        var now = clock.GetUtcNow();

        if (DigestSchedule.Due(now, settings.Digest) is { } week
            && await store.GetAsync(week.To, cancellationToken) is null
            && await store.WantedAsync(cancellationToken))
        {
            var facts = await builder.BuildAsync(week, cancellationToken);
            var digest = DigestText.Compose(facts, settings.PublicBaseUri(), settings.Digest.Zone());
            var queued = await store.QueueAsync(digest, now, cancellationToken);

            if (queued > 0)
            {
                LogQueued(week.To, queued);
            }
        }

        await SendDueAsync(settings, cancellationToken);
        await store.DeleteBeforeAsync(now - TimeSpan.FromDays(settings.HistoryDays), cancellationToken);
    }

    private async Task SendDueAsync(AlertingOptions settings, CancellationToken cancellationToken)
    {
        var now = clock.GetUtcNow();
        var batch = settings.Notifications.BatchSize;
        var lease = (settings.Notifications.SendTimeout * (batch + 1)) + TimeSpan.FromMinutes(1);

        foreach (var due in await store.ClaimDueAsync(now, batch, now + lease, cancellationToken))
        {
            var result = due.Wanted
                ? await email.SendAsync(
                    due.Recipients,
                    EmailSender.SubjectPrefix + due.Digest.Subject,
                    due.Digest.Body,
                    cancellationToken)
                : SendResult.Failed("The channel stopped receiving the digest before it went out.");
            var at = clock.GetUtcNow();

            if (result.Succeeded)
            {
                await store.MarkSentAsync(due.Id, at, cancellationToken);

                continue;
            }

            var error = result.Error ?? "Unknown error";
            var retries = NotificationDispatcher.RetryDelays;
            DateTimeOffset? next = due.Wanted && due.Attempt <= retries.Count ? at + retries[due.Attempt - 1] : null;

            await store.MarkFailedAsync(due.Id, error, at, next, cancellationToken);

            if (next is null)
            {
                LogGaveUp(due.ChannelName, due.Attempt, error);
            }
        }
    }

    [LoggerMessage(
        Level = LogLevel.Information,
        Message = "Queued the weekly digest up to {WeekEnd} for {Channels} channels")]
    private partial void LogQueued(DateTimeOffset weekEnd, int channels);

    [LoggerMessage(
        Level = LogLevel.Warning,
        Message = "The weekly digest to {Channel} failed for good after {Attempt} tries: {Error}")]
    private partial void LogGaveUp(string channel, int attempt, string error);
}
