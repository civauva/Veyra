using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using Veyra.Alerting.Incidents;
using Veyra.Alerting.Routing;
using Veyra.Core.Things;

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
/// <param name="routing">
/// Who each channel is for as it is now (ADR 0065), read when a message goes; <see langword="null"/> where every
/// channel is for everyone, as in tests of sending alone.
/// </param>
/// <param name="thingNames">
/// The display names (ADR 0072), read once a run, which the words of messages use; <see langword="null"/> where there
/// are none, as in tests of sending alone.
/// </param>
internal sealed partial class NotificationDispatcher(
    DeliveryStore deliveries,
    ChannelSender sender,
    IOptionsMonitor<AlertingOptions> options,
    TimeProvider clock,
    ILogger<NotificationDispatcher> logger,
    IncidentSweep? sweep = null,
    ChannelRouting? routing = null,
    IThingNames? thingNames = null)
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
        var names = due.Count == 0 ? ThingNames.None : await ReadNamesAsync(cancellationToken);

        foreach (var delivery in due)
        {
            var audience = routing is null ? null : await routing.AudienceAsync(delivery.Channel, cancellationToken);

            // A team that is gone, or a person whose account is off, hears nothing; the timeline says why.
            if (audience?.Silence is { } silence)
            {
                await deliveries.MarkSkippedAsync(delivery.Id, silence, clock.GetUtcNow(), cancellationToken);

                continue;
            }

            var route = audience is null ? null : ChannelRoute.For(delivery.Channel, audience);

            // A person's own channel goes to their account's address as it is now.
            var sending = audience?.Email is { } email
                ? delivery with { Channel = delivery.Channel with { EmailRecipients = [email] } }
                : delivery;

            if (sending.Notice is { } notice)
            {
                await DispatchIncidentAsync(sending, notice, route, settings.PublicBaseUri(), names, cancellationToken);

                continue;
            }

            if (route is not null && !ChannelHearing.Hears(route, delivery.Alert!))
            {
                await deliveries.MarkSkippedAsync(
                    delivery.Id,
                    ChannelHearing.NothingForIt,
                    clock.GetUtcNow(),
                    cancellationToken);

                continue;
            }

            var result = delivery.Channel.Enabled
                ? await sender.SendAsync(
                    sending.Channel,
                    NotificationMessages.For(
                        delivery.Event!,
                        delivery.Alert!,
                        settings.PublicBaseUri(),
                        delivery.IncidentId is { } incident && delivery.IncidentNumber is { } number
                            ? (incident, number)
                            : null,
                        delivery.FirstNotice,
                        names),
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
        ChannelRoute? route,
        Uri? publicUrl,
        ThingNames names,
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

        // Only what counts for the channel is named to it, and the level is theirs (ADR 0065).
        var told = route is null ? incident : ChannelHearing.Narrow(route, incident);

        if (told is null)
        {
            await deliveries.MarkSkippedAsync(delivery.Id, ChannelHearing.NothingForIt, now, cancellationToken);

            return;
        }

        var result = delivery.Channel.Enabled
            ? await sender.SendAsync(
                delivery.Channel,
                NotificationMessages.ForIncident(
                    notice,
                    told,
                    delivery.Channel.Id,
                    delivery.Id,
                    publicUrl,
                    now,
                    names),
                cancellationToken)
            : SendResult.Failed("The channel was switched off before the message went out.");

        await SettleAsync(delivery, result, delivery.Channel.Enabled, cancellationToken);
    }

    // The display names for this run's words. A failed read costs only the names: the messages go out with the names in
    // telemetry rather than late.
    private async Task<ThingNames> ReadNamesAsync(CancellationToken cancellationToken)
    {
        if (thingNames is null)
        {
            return ThingNames.None;
        }

        try
        {
            return await thingNames.ReadAsync(cancellationToken);
        }
        catch (Exception exception) when (exception is not OperationCanceledException)
        {
            LogNamesUnread(exception);

            return ThingNames.None;
        }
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
        Level = LogLevel.Warning,
        Message = "Display names could not be read; this run of notifications uses the names in telemetry")]
    private partial void LogNamesUnread(Exception exception);

    [LoggerMessage(
        Level = LogLevel.Information,
        Message = "Notification to {Channel} about {Subject} failed on try {Attempt}: {Error}; retrying at {RetryAt}")]
    private partial void LogRetrying(string channel, string subject, int attempt, string error, DateTimeOffset retryAt);

    [LoggerMessage(
        Level = LogLevel.Warning,
        Message = "Notification to {Channel} about {Subject} failed for good after {Attempt} tries: {Error}")]
    private partial void LogGaveUp(string channel, string subject, int attempt, string error);
}
