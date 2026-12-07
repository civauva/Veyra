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

    // A message about the incident that went to the channel: the channel knows of it.
    private const string _told =
        """
        EXISTS (
            SELECT 1 FROM alerting.delivery told
            WHERE told.incident_id = $1 AND told.channel_id = channel.id AND told.state = 1)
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
    /// went hears that it worsened; a channel that heard nothing yet hears that it opened.
    /// </summary>
    /// <param name="transaction">The transaction that raises the incident for them.</param>
    /// <param name="incidentId">The incident.</param>
    /// <param name="dues">The channels, each due after its Critical wait.</param>
    /// <param name="cancellationToken">Cancels the writes.</param>
    /// <returns>A task that completes when the messages are queued.</returns>
    public static async Task BecameCriticalAsync(
        NpgsqlTransaction transaction,
        Guid incidentId,
        IReadOnlyList<ChannelDue> dues,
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
            WHERE EXISTS (
                  SELECT 1 FROM alerting.delivery opened
                  WHERE opened.incident_id = $1 AND opened.channel_id = channel.id AND opened.notice = 1
                    AND opened.state = 1)
              AND NOT EXISTS (
                  SELECT 1 FROM alerting.delivery worsened
                  WHERE worsened.incident_id = $1 AND worsened.channel_id = channel.id AND worsened.notice = 2)
            """,
            incidentId,
            dues,
            cancellationToken);

        // Channels that heard nothing yet, such as one added since the incident opened: this is the first they hear.
        await OpenedAsync(transaction, incidentId, dues, cancellationToken);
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
    /// <param name="cancellationToken">Cancels the writes.</param>
    /// <returns>A task that completes when the messages are queued.</returns>
    public static async Task AcknowledgedAsync(
        NpgsqlTransaction transaction,
        Guid incidentId,
        IReadOnlyList<ChannelDue> dues,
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
            cancellationToken);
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
    /// <param name="cancellationToken">Cancels the writes.</param>
    /// <returns>A task that completes when the messages are queued.</returns>
    public static async Task ResolvedAsync(
        NpgsqlTransaction transaction,
        Guid incidentId,
        IReadOnlyList<ChannelDue> dues,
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
            cancellationToken);
    }

    /// <summary>
    /// Queues the reminders that are due for one incident: when it is open, not acknowledged, and not quiet, to each
    /// of the channels for which it is Critical that reminds, whose last opened, worsened, or reminder message about
    /// it is the channel's interval old, and that has none waiting. Reminders of a Critical ignore quiet hours.
    /// </summary>
    /// <param name="transaction">The sweep's transaction for this incident, which holds the incident's row.</param>
    /// <param name="incidentId">The incident.</param>
    /// <param name="channelIds">The per incident channels for which the incident is Critical.</param>
    /// <param name="now">The current time; reminders are due at once.</param>
    /// <param name="cancellationToken">Cancels the insert.</param>
    /// <returns>How many reminders were queued.</returns>
    public static async Task<int> RemindersAsync(
        NpgsqlTransaction transaction,
        Guid incidentId,
        IReadOnlyList<Guid> channelIds,
        DateTimeOffset now,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(transaction);
        ArgumentNullException.ThrowIfNull(channelIds);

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
              AND (SELECT max(coalesce(told.sent_at, told.last_attempt_at))
                   FROM alerting.delivery told
                   WHERE told.incident_id = incident.id AND told.channel_id = channel.id
                     AND told.notice IN (1, 2, 3) AND told.state IN (1, 2))
                  <= $2 - channel.remind_seconds * interval '1 second'
            """,
            transaction.Connection,
            transaction);
        command.Parameters.AddWithValue(incidentId);
        command.Parameters.AddWithValue(now);
        command.Parameters.AddWithValue(channelIds.ToArray());

        return await command.ExecuteNonQueryAsync(cancellationToken);
    }

    // Runs one statement about an incident ($1), with the chosen channels as $2 and their due times as $3. Nothing
    // chosen means nothing to queue; statements without channels pass null.
    private static async Task ExecuteAsync(
        NpgsqlTransaction transaction,
        string sql,
        Guid incidentId,
        IReadOnlyList<ChannelDue>? dues,
        CancellationToken cancellationToken)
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

        await command.ExecuteNonQueryAsync(cancellationToken);
    }
}
