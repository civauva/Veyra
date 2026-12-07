using Npgsql;
using Veyra.Core.Alerts;

namespace Veyra.Alerting.Notifications;

/// <summary>
/// Queues the messages about incidents for the channels set to one message per incident, and skips those nothing
/// needs any more (ADR 0064). Every method runs in the transaction that changes the incident, so a change is never
/// stored without its messages.
/// </summary>
/// <remarks>
/// A message is queued with its due time, after the channel's wait, and built only when it is sent, so it says what
/// the incident is then.
/// </remarks>
internal static class IncidentOutbox
{
    /// <summary>Why a message never tried before the incident resolved was not sent.</summary>
    public const string ResolvedWithinTheWait = "resolved within the wait";

    /// <summary>Why a reminder was not sent: someone took the incident.</summary>
    public const string Acknowledged = "acknowledged";

    /// <summary>Why a message was not sent: the incident resolved while it was being tried.</summary>
    public const string Resolved = "resolved";

    // Per incident channels that take a level ($3: 3 = critical, 2 = warning), each told after its wait for that level.
    // A channel hears once that an incident opened; the unique index keeps a second opened out.
    private const string _queueOpened =
        """
        INSERT INTO alerting.delivery (incident_id, notice, channel_id, next_attempt_at)
        SELECT $1, 1, id,
               $2 + (CASE WHEN $3 = 3 THEN wait_critical_seconds ELSE wait_warning_seconds END) * interval '1 second'
        FROM alerting.channel
        WHERE enabled AND send_mode = 1 AND CASE $3 WHEN 3 THEN send_critical WHEN 2 THEN send_warning ELSE false END
        ON CONFLICT (incident_id, channel_id, notice) WHERE notice IN (1, 5) DO NOTHING
        """;

    // A message about the incident that went to the channel: the channel knows of it.
    private const string _told =
        """
        EXISTS (
            SELECT 1 FROM alerting.delivery told
            WHERE told.incident_id = $1 AND told.channel_id = channel.id AND told.state = 1)
        """;

    /// <summary>Tells the channels that take the level of a new incident that it opened, after their wait.</summary>
    /// <param name="transaction">The transaction that opens the incident.</param>
    /// <param name="incidentId">The incident.</param>
    /// <param name="severity">The level it opened at.</param>
    /// <param name="at">When it opened; the waits count from here.</param>
    /// <param name="cancellationToken">Cancels the insert.</param>
    /// <returns>A task that completes when the messages are queued.</returns>
    public static Task OpenedAsync(
        NpgsqlTransaction transaction,
        Guid incidentId,
        AlertSeverity severity,
        DateTimeOffset at,
        CancellationToken cancellationToken) =>
        ExecuteAsync(transaction, _queueOpened, cancellationToken, incidentId, at, (short)severity);

    /// <summary>
    /// Tells the channels that take Critical that the incident became Critical: a waiting opened message is due by the
    /// Critical wait at the latest, and says Critical when it goes; a channel whose opened message went hears that it
    /// worsened; a channel that takes only Critical hears that it opened.
    /// </summary>
    /// <param name="transaction">The transaction that raises the incident.</param>
    /// <param name="incidentId">The incident.</param>
    /// <param name="at">When it became Critical; the waits count from here.</param>
    /// <param name="cancellationToken">Cancels the writes.</param>
    /// <returns>A task that completes when the messages are queued.</returns>
    public static async Task BecameCriticalAsync(
        NpgsqlTransaction transaction,
        Guid incidentId,
        DateTimeOffset at,
        CancellationToken cancellationToken)
    {
        await ExecuteAsync(
            transaction,
            """
            UPDATE alerting.delivery waiting
            SET next_attempt_at =
                least(waiting.next_attempt_at, $2 + channel.wait_critical_seconds * interval '1 second')
            FROM alerting.channel channel
            WHERE channel.id = waiting.channel_id
              AND waiting.incident_id = $1 AND waiting.notice = 1 AND waiting.state = 0 AND waiting.attempts = 0
              AND channel.enabled AND channel.send_mode = 1 AND channel.send_critical
            """,
            cancellationToken,
            incidentId,
            at);

        await ExecuteAsync(
            transaction,
            """
            INSERT INTO alerting.delivery (incident_id, notice, channel_id, next_attempt_at)
            SELECT $1, 2, channel.id, $2 + channel.wait_critical_seconds * interval '1 second'
            FROM alerting.channel channel
            WHERE channel.enabled AND channel.send_mode = 1 AND channel.send_critical
              AND EXISTS (
                  SELECT 1 FROM alerting.delivery opened
                  WHERE opened.incident_id = $1 AND opened.channel_id = channel.id AND opened.notice = 1
                    AND opened.state = 1)
              AND NOT EXISTS (
                  SELECT 1 FROM alerting.delivery worsened
                  WHERE worsened.incident_id = $1 AND worsened.channel_id = channel.id AND worsened.notice = 2)
            """,
            cancellationToken,
            incidentId,
            at);

        // Channels that heard nothing yet, as one that takes only Critical: this is the first they hear.
        await OpenedAsync(transaction, incidentId, AlertSeverity.Critical, at, cancellationToken);
    }

    /// <summary>
    /// Tells the channels a message about the incident went to that someone acknowledged it, at once, and skips the
    /// reminders still waiting.
    /// </summary>
    /// <param name="transaction">The transaction that acknowledges the incident.</param>
    /// <param name="incidentId">The incident.</param>
    /// <param name="at">When it was acknowledged.</param>
    /// <param name="cancellationToken">Cancels the writes.</param>
    /// <returns>A task that completes when the messages are queued.</returns>
    public static async Task AcknowledgedAsync(
        NpgsqlTransaction transaction,
        Guid incidentId,
        DateTimeOffset at,
        CancellationToken cancellationToken)
    {
        await ExecuteAsync(
            transaction,
            $"""
            UPDATE alerting.delivery
            SET state = 3, skip_reason = '{Acknowledged}'
            WHERE incident_id = $1 AND notice = 3 AND state = 0
            """,
            cancellationToken,
            incidentId);

        await ExecuteAsync(
            transaction,
            $"""
            INSERT INTO alerting.delivery (incident_id, notice, channel_id, next_attempt_at)
            SELECT $1, 4, channel.id, $2
            FROM alerting.channel channel
            WHERE channel.enabled AND channel.send_mode = 1 AND {_told}
            """,
            cancellationToken,
            incidentId,
            at);
    }

    /// <summary>
    /// Skips the messages about a resolved incident that nothing needs any more, and tells the channels that take
    /// resolutions, and that a message about it went to, that it resolved.
    /// </summary>
    /// <param name="transaction">The transaction that resolves the incident.</param>
    /// <param name="incidentId">The incident.</param>
    /// <param name="at">When it resolved.</param>
    /// <param name="cancellationToken">Cancels the writes.</param>
    /// <returns>A task that completes when the messages are queued.</returns>
    public static async Task ResolvedAsync(
        NpgsqlTransaction transaction,
        Guid incidentId,
        DateTimeOffset at,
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
            cancellationToken,
            incidentId);

        await ExecuteAsync(
            transaction,
            $"""
            INSERT INTO alerting.delivery (incident_id, notice, channel_id, next_attempt_at)
            SELECT $1, 5, channel.id, $2
            FROM alerting.channel channel
            WHERE channel.enabled AND channel.send_mode = 1 AND channel.send_resolved AND {_told}
            ON CONFLICT (incident_id, channel_id, notice) WHERE notice IN (1, 5) DO NOTHING
            """,
            cancellationToken,
            incidentId,
            at);
    }

    /// <summary>
    /// Queues the reminders that are due for one incident: when it is Critical, open, not acknowledged, and not quiet,
    /// to each per incident channel that takes Critical and reminds, whose last opened, worsened, or reminder message
    /// about it is the channel's interval old, and that has none waiting.
    /// </summary>
    /// <param name="transaction">The sweep's transaction for this incident, which holds the incident's row.</param>
    /// <param name="incidentId">The incident.</param>
    /// <param name="now">The current time; reminders are due at once.</param>
    /// <param name="cancellationToken">Cancels the insert.</param>
    /// <returns>How many reminders were queued.</returns>
    public static async Task<int> RemindersAsync(
        NpgsqlTransaction transaction,
        Guid incidentId,
        DateTimeOffset now,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(transaction);

        await using var command = new NpgsqlCommand(
            """
            INSERT INTO alerting.delivery (incident_id, notice, channel_id, next_attempt_at)
            SELECT incident.id, 3, channel.id, $2
            FROM alerting.incident incident
            CROSS JOIN alerting.channel channel
            WHERE incident.id = $1
              AND incident.state = 'open' AND incident.severity = 3 AND incident.quiet_since IS NULL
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

        return await command.ExecuteNonQueryAsync(cancellationToken);
    }

    private static async Task ExecuteAsync(
        NpgsqlTransaction transaction,
        string sql,
        CancellationToken cancellationToken,
        params object[] values)
    {
        ArgumentNullException.ThrowIfNull(transaction);

        await using var command = new NpgsqlCommand(sql, transaction.Connection, transaction);

        foreach (var value in values)
        {
            command.Parameters.AddWithValue(value);
        }

        await command.ExecuteNonQueryAsync(cancellationToken);
    }
}
