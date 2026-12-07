using Npgsql;
using Veyra.Alerting.Routing;

namespace Veyra.Alerting.Notifications;

/// <summary>
/// Queues the messages about incidents for the channels set to one message per incident, and skips those nothing
/// needs any more (ADR 0064). Every method runs in the transaction that changes the incident, so a change is never
/// stored without its messages.
/// </summary>
/// <remarks>
/// Which channels hear a change, and when, is decided in C# from the routes kept in memory (ADR 0065,
/// <see cref="IncidentRouting"/>); each method gets those channels with their due times and only checks here what the
/// outbox itself knows: whether a channel was told, and whether a message is still waiting. A message is built only
/// when it is sent, so it says what the incident is then.
/// </remarks>
internal static class IncidentOutbox
{
    /// <summary>Why a message never tried before the incident resolved was not sent.</summary>
    public const string ResolvedWithinTheWait = "resolved within the wait";

    /// <summary>Why a reminder was not sent: someone took the incident.</summary>
    public const string Acknowledged = "acknowledged";

    /// <summary>Why a message was not sent: the incident resolved while it was being tried.</summary>
    public const string Resolved = "resolved";

    // The channels routing chose ($2) with their due times ($3), still switched on and told per incident.
    private const string _chosen =
        """
        unnest($2::uuid[], $3::timestamptz[]) AS due(channel_id, at)
        JOIN alerting.channel channel ON channel.id = due.channel_id AND channel.enabled AND channel.send_mode = 1
        """;

    // A message about an alert that counts for the channel ($4 with $5), sent before the channel was told per incident,
    // as for an incident open during the upgrade to ADR 0064: the channel knows of the incident.
    private const string _toldByAlert =
        """
        EXISTS (
            SELECT 1
            FROM unnest($4::uuid[], $5::uuid[]) AS counted(channel_id, alert_id)
            JOIN alerting.alert_event event ON event.alert_id = counted.alert_id
            JOIN alerting.delivery old ON old.event_id = event.id AND old.channel_id = counted.channel_id
            WHERE counted.channel_id = channel.id AND old.state = 1)
        """;

    // A message about the incident, or about one of its alerts that counts for the channel, went to the channel: the
    // channel knows of it.
    private const string _told =
        $"""
        (EXISTS (
             SELECT 1 FROM alerting.delivery told
             WHERE told.incident_id = $1 AND told.channel_id = channel.id AND told.state = 1)
         OR {_toldByAlert})
        """;

    /// <summary>
    /// Tells the channels the incident opens for that it opened. A channel hears once that an incident opened; the
    /// unique index keeps a second opened out.
    /// </summary>
    /// <param name="transaction">The transaction that adds the alert that counts for them.</param>
    /// <param name="incidentId">The incident.</param>
    /// <param name="dues">The channels, each due after its wait, and for a Warning after its quiet hours.</param>
    /// <param name="cancellationToken">Cancels the insert.</param>
    /// <returns>A task that completes when the messages are queued.</returns>
    public static Task OpenedAsync(
        NpgsqlTransaction transaction,
        Guid incidentId,
        IReadOnlyList<ChannelDue> dues,
        CancellationToken cancellationToken) =>
        ExecuteAsync(
            transaction,
            $"""
            INSERT INTO alerting.delivery (incident_id, notice, channel_id, next_attempt_at)
            SELECT $1, 1, due.channel_id, due.at
            FROM {_chosen}
            ON CONFLICT (incident_id, channel_id, notice) WHERE notice IN (1, 5) DO NOTHING
            """,
            incidentId,
            dues,
            cancellationToken);

    /// <summary>
    /// Tells the channels for which the incident became Critical: a waiting opened message is due by the Critical
    /// wait at the latest, whatever the quiet hours, and says Critical when it goes; a channel whose opened message
    /// went, or that an alert message told of it, hears that it worsened; a channel that heard nothing yet hears that
    /// it opened.
    /// </summary>
    /// <param name="transaction">The transaction that raises the incident for them.</param>
    /// <param name="incidentId">The incident.</param>
    /// <param name="dues">The channels, each due after its Critical wait.</param>
    /// <param name="counted">
    /// The alerts that counted for each channel before the incident became Critical for it.
    /// </param>
    /// <param name="cancellationToken">Cancels the writes.</param>
    /// <returns>A task that completes when the messages are queued.</returns>
    public static async Task BecameCriticalAsync(
        NpgsqlTransaction transaction,
        Guid incidentId,
        IReadOnlyList<ChannelDue> dues,
        IReadOnlyList<CountedAlert> counted,
        CancellationToken cancellationToken)
    {
        await ExecuteAsync(
            transaction,
            """
            UPDATE alerting.delivery waiting
            SET next_attempt_at = least(waiting.next_attempt_at, due.at)
            FROM unnest($2::uuid[], $3::timestamptz[]) AS due(channel_id, at)
            WHERE waiting.channel_id = due.channel_id
              AND waiting.incident_id = $1 AND waiting.notice = 1 AND waiting.state = 0 AND waiting.attempts = 0
            """,
            incidentId,
            dues,
            cancellationToken);

        await ExecuteAsync(
            transaction,
            $"""
            INSERT INTO alerting.delivery (incident_id, notice, channel_id, next_attempt_at)
            SELECT $1, 2, due.channel_id, due.at
            FROM {_chosen}
            WHERE (EXISTS (
                       SELECT 1 FROM alerting.delivery opened
                       WHERE opened.incident_id = $1 AND opened.channel_id = channel.id AND opened.notice = 1
                         AND opened.state = 1)
                   OR {_toldByAlert})
              AND NOT EXISTS (
                  SELECT 1 FROM alerting.delivery worsened
                  WHERE worsened.incident_id = $1 AND worsened.channel_id = channel.id AND worsened.notice = 2)
            """,
            incidentId,
            dues,
            cancellationToken,
            counted);

        // Channels that heard nothing yet, such as one added since the incident opened: this is the first they hear.
        // One that an alert message told of it heard already, and is told of no late opening.
        await ExecuteAsync(
            transaction,
            $"""
            INSERT INTO alerting.delivery (incident_id, notice, channel_id, next_attempt_at)
            SELECT $1, 1, due.channel_id, due.at
            FROM {_chosen}
            WHERE NOT {_toldByAlert}
            ON CONFLICT (incident_id, channel_id, notice) WHERE notice IN (1, 5) DO NOTHING
            """,
            incidentId,
            dues,
            cancellationToken,
            counted);
    }

    /// <summary>
    /// Tells the channels a message about the incident went to that someone acknowledged it, and skips the reminders
    /// still waiting.
    /// </summary>
    /// <param name="transaction">The transaction that acknowledges the incident.</param>
    /// <param name="incidentId">The incident.</param>
    /// <param name="dues">
    /// The channels the incident counts for, each due at once, or after its quiet hours when the incident is a Warning
    /// for it.
    /// </param>
    /// <param name="counted">The alerts that count for each channel: a message about one of them told it.</param>
    /// <param name="cancellationToken">Cancels the writes.</param>
    /// <returns>A task that completes when the messages are queued.</returns>
    public static async Task AcknowledgedAsync(
        NpgsqlTransaction transaction,
        Guid incidentId,
        IReadOnlyList<ChannelDue> dues,
        IReadOnlyList<CountedAlert> counted,
        CancellationToken cancellationToken)
    {
        await ExecuteAsync(
            transaction,
            $"""
            UPDATE alerting.delivery
            SET state = 3, skip_reason = '{Acknowledged}'
            WHERE incident_id = $1 AND notice = 3 AND state = 0
            """,
            incidentId,
            null,
            cancellationToken);

        await ExecuteAsync(
            transaction,
            $"""
            INSERT INTO alerting.delivery (incident_id, notice, channel_id, next_attempt_at)
            SELECT $1, 4, due.channel_id, due.at
            FROM {_chosen}
            WHERE {_told}
            """,
            incidentId,
            dues,
            cancellationToken,
            counted);
    }

    /// <summary>
    /// Skips the messages about a resolved incident that nothing needs any more, and tells the channels that take
    /// resolutions, and that a message about it went to, that it resolved.
    /// </summary>
    /// <param name="transaction">The transaction that resolves the incident.</param>
    /// <param name="incidentId">The incident.</param>
    /// <param name="dues">
    /// The channels the incident counts for, each due at once, or after its quiet hours when the incident is a Warning
    /// for it.
    /// </param>
    /// <param name="counted">The alerts that count for each channel: a message about one of them told it.</param>
    /// <param name="cancellationToken">Cancels the writes.</param>
    /// <returns>A task that completes when the messages are queued.</returns>
    public static async Task ResolvedAsync(
        NpgsqlTransaction transaction,
        Guid incidentId,
        IReadOnlyList<ChannelDue> dues,
        IReadOnlyList<CountedAlert> counted,
        CancellationToken cancellationToken)
    {
        // An opened or worsened message never tried was still waiting: nobody needs to hear of it now.
        await ExecuteAsync(
            transaction,
            $"""
            UPDATE alerting.delivery
            SET state = 3,
                skip_reason = CASE WHEN notice IN (1, 2) AND attempts = 0 THEN '{ResolvedWithinTheWait}'
                                   ELSE '{Resolved}' END
            WHERE incident_id = $1 AND notice IN (1, 2, 3) AND state = 0
            """,
            incidentId,
            null,
            cancellationToken);

        await ExecuteAsync(
            transaction,
            $"""
            INSERT INTO alerting.delivery (incident_id, notice, channel_id, next_attempt_at)
            SELECT $1, 5, due.channel_id, due.at
            FROM {_chosen}
            WHERE channel.send_resolved AND {_told}
            ON CONFLICT (incident_id, channel_id, notice) WHERE notice IN (1, 5) DO NOTHING
            """,
            incidentId,
            dues,
            cancellationToken,
            counted);
    }

    /// <summary>
    /// Queues the reminders that are due for one incident: when it is open, not acknowledged, and not quiet, to each
    /// of the channels for which it is Critical that reminds, whose last opened, worsened, or reminder message about
    /// it is the channel's interval old, and that has none waiting. Reminders of a Critical ignore quiet hours. For an
    /// incident open during the upgrade to ADR 0064, the alert messages that told the channel of it count too.
    /// </summary>
    /// <param name="transaction">The sweep's transaction for this incident, which holds the incident's row.</param>
    /// <param name="incidentId">The incident.</param>
    /// <param name="channelIds">The per incident channels for which the incident is Critical.</param>
    /// <param name="counted">The alerts that count for each channel: a message about one of them told it.</param>
    /// <param name="now">The current time; reminders are due at once.</param>
    /// <param name="cancellationToken">Cancels the insert.</param>
    /// <returns>How many reminders were queued.</returns>
    public static async Task<int> RemindersAsync(
        NpgsqlTransaction transaction,
        Guid incidentId,
        IReadOnlyList<Guid> channelIds,
        IReadOnlyList<CountedAlert> counted,
        DateTimeOffset now,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(transaction);
        ArgumentNullException.ThrowIfNull(channelIds);
        ArgumentNullException.ThrowIfNull(counted);

        if (channelIds.Count == 0)
        {
            return 0;
        }

        await using var command = new NpgsqlCommand(
            """
            INSERT INTO alerting.delivery (incident_id, notice, channel_id, next_attempt_at)
            SELECT incident.id, 3, channel.id, $2
            FROM alerting.incident incident
            CROSS JOIN alerting.channel channel
            WHERE incident.id = $1
              AND channel.id = ANY($3)
              AND incident.state = 'open' AND incident.quiet_since IS NULL
              AND channel.enabled AND channel.send_mode = 1 AND channel.send_critical AND channel.remind_seconds > 0
              AND NOT EXISTS (
                  SELECT 1 FROM alerting.delivery waiting
                  WHERE waiting.incident_id = incident.id AND waiting.channel_id = channel.id
                    AND waiting.notice IN (1, 2, 3) AND waiting.state = 0)
              AND greatest(
                      (SELECT max(coalesce(told.sent_at, told.last_attempt_at))
                       FROM alerting.delivery told
                       WHERE told.incident_id = incident.id AND told.channel_id = channel.id
                         AND told.notice IN (1, 2, 3) AND told.state IN (1, 2)),
                      (SELECT max(old.sent_at)
                       FROM unnest($4::uuid[], $5::uuid[]) AS counted(channel_id, alert_id)
                       JOIN alerting.alert_event event ON event.alert_id = counted.alert_id
                       JOIN alerting.delivery old ON old.event_id = event.id AND old.channel_id = counted.channel_id
                       WHERE counted.channel_id = channel.id AND old.state = 1))
                  <= $2 - channel.remind_seconds * interval '1 second'
            """,
            transaction.Connection,
            transaction);
        command.Parameters.AddWithValue(incidentId);
        command.Parameters.AddWithValue(now);
        command.Parameters.AddWithValue(channelIds.ToArray());
        AddCounted(command, counted);

        return await command.ExecuteNonQueryAsync(cancellationToken);
    }

    // Runs one statement about an incident ($1), with the chosen channels as $2 and their due times as $3, and for one
    // that asks whether a channel was told, the alerts that count for each channel as $4 and $5. Nothing chosen means
    // nothing to queue; statements without channels pass null.
    private static async Task ExecuteAsync(
        NpgsqlTransaction transaction,
        string sql,
        Guid incidentId,
        IReadOnlyList<ChannelDue>? dues,
        CancellationToken cancellationToken,
        IReadOnlyList<CountedAlert>? counted = null)
    {
        ArgumentNullException.ThrowIfNull(transaction);

        if (dues is { Count: 0 })
        {
            return;
        }

        await using var command = new NpgsqlCommand(sql, transaction.Connection, transaction);
        command.Parameters.AddWithValue(incidentId);

        if (dues is not null)
        {
            command.Parameters.AddWithValue(dues.Select(due => due.ChannelId).ToArray());
            command.Parameters.AddWithValue(dues.Select(due => due.At).ToArray());
        }

        if (counted is not null)
        {
            AddCounted(command, counted);
        }

        await command.ExecuteNonQueryAsync(cancellationToken);
    }

    // The alerts that count for each channel, as two arrays the told checks unnest.
    private static void AddCounted(NpgsqlCommand command, IReadOnlyList<CountedAlert> counted)
    {
        command.Parameters.AddWithValue(counted.Select(pair => pair.ChannelId).ToArray());
        command.Parameters.AddWithValue(counted.Select(pair => pair.AlertId).ToArray());
    }
}
