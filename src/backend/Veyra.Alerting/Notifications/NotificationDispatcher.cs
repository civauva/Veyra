using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using Veyra.Alerting.Incidents;

namespace Veyra.Alerting.Notifications;

/// <summary>
/// Sends the queued notifications that are due, and settles each one: sent, retried later, failed for good, or skipped
/// because nothing needs it any more (ADR 0064).
/// </summary>
/// <param name="deliveries">The queue.</param>
/// <param name="sender">Sends to a channel.</param>
/// <param name="options">The Alerting settings with the batch size, the time limit, and the public address.</param>
/// <param name="clock">The current time, for due times and retries.</param>
/// <param name="logger">Receives every failed try.</param>
/// <param name="sweep">
/// Resolves quiet incidents and queues reminders before each run sends; <see langword="null"/> where incidents are not
/// swept, as in tests of sending alone.
/// </param>
internal sealed partial class NotificationDispatcher(
    DeliveryStore deliveries,
    ChannelSender sender,
    IOptionsMonitor<AlertingOptions> options,
    TimeProvider clock,
    ILogger<NotificationDispatcher> logger,
    IncidentSweep? sweep = null)
{
    /// <summary>
    /// The waits between tries. After the last one fails, the message has failed for good: six tries over about
    /// 25 minutes, long enough to ride out a restart of the receiver, short enough that the news is still news.
    /// </summary>
    public static readonly IReadOnlyList<TimeSpan> RetryDelays =
    [
        TimeSpan.FromSeconds(30),
        TimeSpan.FromMinutes(1),
        TimeSpan.FromMinutes(2),
        TimeSpan.FromMinutes(5),
        TimeSpan.FromMinutes(15),
    ];

    /// <summary>
    /// Resolves the quiet incidents whose quiet period ended and queues the reminders that are due (ADR 0064). The
    /// dispatch run calls it once before it sends, so what it queues goes out in the same run.
    /// </summary>
    /// <param name="cancellationToken">Cancels the run when Veyra stops.</param>
    /// <returns>What the sweep did; nothing when incidents are not swept.</returns>
    public Task<IncidentSweepResult> SweepAsync(CancellationToken cancellationToken) =>
        sweep?.RunAsync(clock.GetUtcNow(), cancellationToken) ?? Task.FromResult(new IncidentSweepResult(0, 0));

    /// <summary>Sends one batch of due messages.</summary>
    /// <param name="cancellationToken">Cancels the run when Veyra stops.</param>
    /// <returns>How many messages were tried or skipped.</returns>
    public async Task<int> DispatchAsync(CancellationToken cancellationToken)
    {
        var settings = options.CurrentValue;
        var now = clock.GetUtcNow();

        // The lease covers every try of the batch in turn, with room to spare, so nothing is claimed twice.
        var batch = settings.Notifications.BatchSize;
        var lease = (settings.Notifications.SendTimeout * (batch + 1)) + TimeSpan.FromMinutes(1);
        var due = await deliveries.ClaimDueAsync(now, batch, now + lease, cancellationToken);

        foreach (var delivery in due)
        {
            if (delivery.Notice is { } notice)
            {
                await DispatchIncidentAsync(delivery, notice, settings.PublicBaseUri(), cancellationToken);

                continue;
            }

            var result = delivery.Channel.Enabled
                ? await sender.SendAsync(
                    delivery.Channel,
                    NotificationMessages.For(
                        delivery.Event!,
                        delivery.Alert!,
                        settings.PublicBaseUri(),
                        delivery.IncidentId is { } incident && delivery.IncidentNumber is { } number
                            ? (incident, number)
                            : null,
                        delivery.FirstNotice),
                    cancellationToken)
                : SendResult.Failed("The channel was switched off before the message went out.");

            await SettleAsync(delivery, result, delivery.Channel.Enabled, cancellationToken);
        }

        return due.Count;
    }

    // A message about an incident is built now, from the incident as it is, or skipped when the incident no longer
    // needs it, such as an opened message of an incident that resolved since it was queued.
    private async Task DispatchIncidentAsync(
        DueDelivery delivery,
        IncidentNotice notice,
        Uri? publicUrl,
        CancellationToken cancellationToken)
    {
        var now = clock.GetUtcNow();

        if (delivery.Incident is not { } incident)
        {
            await deliveries.MarkSkippedAsync(delivery.Id, IncidentOutbox.Resolved, now, cancellationToken);

            return;
        }

        if (NotificationMessages.SkipReason(notice, incident.Incident.Status) is { } reason)
        {
            await deliveries.MarkSkippedAsync(delivery.Id, reason, now, cancellationToken);

            return;
        }

        var result = delivery.Channel.Enabled
            ? await sender.SendAsync(
                delivery.Channel,
                NotificationMessages.ForIncident(notice, incident, delivery.Channel.Id, delivery.Id, publicUrl, now),
                cancellationToken)
            : SendResult.Failed("The channel was switched off before the message went out.");

        await SettleAsync(delivery, result, delivery.Channel.Enabled, cancellationToken);
    }

    private async Task SettleAsync(
        DueDelivery delivery,
        SendResult result,
        bool retry,
        CancellationToken cancellationToken)
    {
        var at = clock.GetUtcNow();

        if (result.Succeeded)
        {
            await deliveries.MarkSentAsync(delivery.Id, result.Status, at, cancellationToken);

            return;
        }

        var error = result.Error ?? "Unknown error";
        DateTimeOffset? next = retry && delivery.Attempt <= RetryDelays.Count
            ? at + RetryDelays[delivery.Attempt - 1]
            : null;

        await deliveries.MarkFailedAsync(delivery.Id, error, result.Status, at, next, cancellationToken);

        // What the message was about, for the log: the alert's block, or the incident's key.
        var subject = delivery.Alert?.Subject.Name
            ?? delivery.Incident?.Incident.Key
            ?? delivery.IncidentId?.ToString()
            ?? "?";

        if (next is { } retryAt)
        {
            LogRetrying(delivery.Channel.Name, subject, delivery.Attempt, error, retryAt);
        }
        else
        {
            LogGaveUp(delivery.Channel.Name, subject, delivery.Attempt, error);
        }
    }

    [LoggerMessage(
        Level = LogLevel.Information,
        Message = "Notification to {Channel} about {Subject} failed on try {Attempt}: {Error}; retrying at {RetryAt}")]
    private partial void LogRetrying(string channel, string subject, int attempt, string error, DateTimeOffset retryAt);

    [LoggerMessage(
        Level = LogLevel.Warning,
        Message = "Notification to {Channel} about {Subject} failed for good after {Attempt} tries: {Error}")]
    private partial void LogGaveUp(string channel, string subject, int attempt, string error);
}
