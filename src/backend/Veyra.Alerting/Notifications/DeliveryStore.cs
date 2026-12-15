using Npgsql;
using NpgsqlTypes;
using Veyra.Alerting.Alerts;
using Veyra.Alerting.Incidents;
using Veyra.Core.Alerts;

namespace Veyra.Alerting.Notifications;

/// <summary>
/// Reads and updates the queued notifications in <c>alerting.delivery</c>. The alert store queues them; the
/// dispatcher claims, sends, and settles them here.
/// </summary>
/// <param name="dataSource">The PostgreSQL connection pool.</param>
internal sealed class DeliveryStore(NpgsqlDataSource dataSource)
{
    /// <summary>
    /// The most times a delivery is claimed. A send that fails is retried a few times and then given up on by the
    /// dispatcher; one whose send never ends, because Veyra stopped mid-send or the message cannot be built, would
    /// otherwise be claimed again after every lease for ever (VEY-247). It is failed for good instead.
    /// </summary>
    public const int MaxAttempts = 10;

    /// <summary>The error a delivery failed for good by <see cref="MaxAttempts"/> shows.</summary>
    public static readonly string TooManyAttempts =
        $"Veyra stopped trying: the message was tried {MaxAttempts} times and never finished.";
    // Who a claimed message's channel is for (ADR 0065), read from the channel joined as c.
    private static readonly string _routingColumns = string.Join(
        ", ",
        ChannelStore.RoutingColumns.Split(", ").Select(column => "c." + column));

    // The alerts of incidents, read the way the incident's screen reads them.
    private readonly AlertStore _alerts = new(dataSource);

    /// <summary>
    /// Claims the deliveries that are due, oldest first. Each claimed delivery counts one more try and is leased: its
    /// next try moves to <paramref name="leaseUntil"/>, so a crash during sending only delays it.
    /// </summary>
    /// <remarks>
    /// <c>FOR UPDATE SKIP LOCKED</c> lets two Veyra instances claim side by side without sending anything twice. A
    /// message about a quiet incident is held until the incident opens again or resolves (ADR 0064): its alerts all
    /// ended, so it is not news yet, and may never be.
    /// </remarks>
    /// <param name="now">The current time.</param>
    /// <param name="limit">The most deliveries to claim.</param>
    /// <param name="leaseUntil">When a claimed delivery becomes due again if it is never settled.</param>
    /// <param name="cancellationToken">Cancels the claim.</param>
    /// <returns>The claimed deliveries, a message about an incident with the incident as it is now.</returns>
    public async Task<IReadOnlyList<DueDelivery>> ClaimDueAsync(
        DateTimeOffset now,
        int limit,
        DateTimeOffset leaseUntil,
        CancellationToken cancellationToken)
    {
        var claimed = new List<DueDelivery>();

        await using (var giveUp = dataSource.CreateCommand(
            """
            UPDATE alerting.delivery
            SET state = 2, last_attempt_at = $1, last_error = $3
            WHERE state = 0 AND next_attempt_at <= $1 AND attempts >= $2
            """))
        {
            giveUp.Parameters.AddWithValue(now);
            giveUp.Parameters.AddWithValue(MaxAttempts);
            giveUp.Parameters.AddWithValue(TooManyAttempts);
            await giveUp.ExecuteNonQueryAsync(cancellationToken);
        }

        await using (var command = dataSource.CreateCommand(
            $"""
            WITH claimed AS (
                UPDATE alerting.delivery
                SET attempts = attempts + 1, next_attempt_at = $3
                WHERE id IN (
                    SELECT due.id FROM alerting.delivery due
                    WHERE due.state = 0 AND due.next_attempt_at <= $1
                      AND NOT EXISTS (
                          SELECT 1 FROM alerting.incident quiet
                          WHERE quiet.id = due.incident_id AND quiet.quiet_since IS NOT NULL)
                    ORDER BY due.next_attempt_at, due.id
                    LIMIT $2
                    FOR UPDATE SKIP LOCKED)
                RETURNING id, attempts, event_id, channel_id, incident_id, notice)
            SELECT claimed.id, claimed.attempts,
                   e.id, e.alert_id, e.kind, e.severity, e.value, e.at,
                   a.rule, a.environment, a.block_name, a.severity, a.value, a.peak, a.threshold, a.window_seconds,
                   a.opened_at, a.updated_at, a.resolved_at,
                   c.id, c.name, c.kind, c.enabled, c.send_critical, c.send_warning, c.send_resolved,
                   c.webhook_url_protected, c.webhook_url_hint, c.email_recipients, c.created_at, c.updated_at,
                   a.block_kind, a.part, i.id, i.number,
                   NOT EXISTS (
                       SELECT 1 FROM alerting.alert_event earlier
                       WHERE earlier.alert_id = e.alert_id AND earlier.id < e.id AND earlier.severity >= 2),
                   claimed.notice, c.send_mode, c.wait_critical_seconds, c.wait_warning_seconds, c.remind_seconds,
                   {_routingColumns}
            FROM claimed
            LEFT JOIN alerting.alert_event e ON e.id = claimed.event_id
            LEFT JOIN alerting.alert a ON a.id = e.alert_id
            JOIN alerting.channel c ON c.id = claimed.channel_id
            LEFT JOIN alerting.incident_alert ia ON ia.alert_id = a.id
            LEFT JOIN alerting.incident i ON i.id = coalesce(claimed.incident_id, ia.incident_id)
            ORDER BY claimed.id
            """))
        {
            command.Parameters.AddWithValue(now);
            command.Parameters.AddWithValue(limit);
            command.Parameters.AddWithValue(leaseUntil);

            await using var reader = await command.ExecuteReaderAsync(cancellationToken);

            while (await reader.ReadAsync(cancellationToken))
            {
                claimed.Add(ReadDue(reader));
            }
        }

        // Messages about incidents are built from the incident as it is now, so read it, and its alerts, now.
        var incidentIds = claimed
            .Where(delivery => delivery.Notice is not null && delivery.IncidentId is not null)
            .Select(delivery => delivery.IncidentId!.Value)
            .Distinct()
            .ToList();

        if (incidentIds.Count == 0)
        {
            return claimed;
        }

        var snapshots = await ReadIncidentsAsync(incidentIds, cancellationToken);

        return
        [
            .. claimed.Select(delivery => delivery.Notice is not null && delivery.IncidentId is { } id
                ? delivery with { Incident = snapshots.GetValueOrDefault(id) }
                : delivery),
        ];
    }

    /// <summary>
    /// Settles a delivery that is not sent because nothing needs it any more, such as a message about an incident that
    /// resolved since it was queued (ADR 0064).
    /// </summary>
    /// <param name="id">The delivery's ID.</param>
    /// <param name="reason">Why, in the words the timelines show.</param>
    /// <param name="at">When it was skipped; it stands in for the due time, which the claim's lease replaced.</param>
    /// <param name="cancellationToken">Cancels the update.</param>
    /// <returns>A task that completes when the delivery is settled.</returns>
    public async Task MarkSkippedAsync(long id, string reason, DateTimeOffset at, CancellationToken cancellationToken)
    {
        await using var command = dataSource.CreateCommand(
            "UPDATE alerting.delivery SET state = 3, skip_reason = $2, next_attempt_at = $3 WHERE id = $1");
        command.Parameters.AddWithValue(id);
        command.Parameters.AddWithValue(reason);
        command.Parameters.AddWithValue(at);

        await command.ExecuteNonQueryAsync(cancellationToken);
    }

    /// <summary>
    /// Counts the deliveries still to be sent: never tried yet, and failed but to be tried again (ADR 0045).
    /// </summary>
    /// <param name="cancellationToken">Cancels the count.</param>
    /// <returns>The counts.</returns>
    public async Task<DeliveryBacklog> CountWaitingAsync(CancellationToken cancellationToken)
    {
        await using var command = dataSource.CreateCommand(
            """
            SELECT count(*) FILTER (WHERE attempts = 0), count(*) FILTER (WHERE attempts > 0)
            FROM alerting.delivery
            WHERE state = 0
            """);
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);
        await reader.ReadAsync(cancellationToken);

        return new DeliveryBacklog(reader.GetInt64(0), reader.GetInt64(1));
    }

    /// <summary>Settles a delivery the channel accepted.</summary>
    /// <param name="id">The delivery's ID.</param>
    /// <param name="status">The HTTP status of a webhook's response; <see langword="null"/> for email.</param>
    /// <param name="at">When the channel accepted it.</param>
    /// <param name="cancellationToken">Cancels the update.</param>
    /// <returns>A task that completes when the delivery is settled.</returns>
    public async Task MarkSentAsync(long id, int? status, DateTimeOffset at, CancellationToken cancellationToken)
    {
        await using var command = dataSource.CreateCommand(
            """
            UPDATE alerting.delivery
            SET state = 1, sent_at = $3, last_attempt_at = $3, last_status = $2, last_error = NULL
            WHERE id = $1
            """);
        command.Parameters.AddWithValue(id);
        command.Parameters.AddWithValue(NpgsqlDbType.Integer, (object?)status ?? DBNull.Value);
        command.Parameters.AddWithValue(at);

        await command.ExecuteNonQueryAsync(cancellationToken);
    }

    /// <summary>
    /// Records a failed try. With a next try time the delivery waits for it; without one it has failed for good.
    /// </summary>
    /// <param name="id">The delivery's ID.</param>
    /// <param name="error">Why it failed, in words for an administrator.</param>
    /// <param name="status">The HTTP status of a webhook's response, if there was one.</param>
    /// <param name="at">When the try ended.</param>
    /// <param name="nextAttemptAt">When to try again, or <see langword="null"/> to give up.</param>
    /// <param name="cancellationToken">Cancels the update.</param>
    /// <returns>A task that completes when the try is recorded.</returns>
    public async Task MarkFailedAsync(
        long id,
        string error,
        int? status,
        DateTimeOffset at,
        DateTimeOffset? nextAttemptAt,
        CancellationToken cancellationToken)
    {
        await using var command = dataSource.CreateCommand(
            """
            UPDATE alerting.delivery
            SET state = CASE WHEN $5::timestamptz IS NULL THEN 2 ELSE 0 END,
                next_attempt_at = coalesce($5, next_attempt_at),
                last_attempt_at = $4,
                last_status = $3,
                last_error = $2
            WHERE id = $1
            """);
        command.Parameters.AddWithValue(id);
        command.Parameters.AddWithValue(error);
        command.Parameters.AddWithValue(NpgsqlDbType.Integer, (object?)status ?? DBNull.Value);
        command.Parameters.AddWithValue(at);
        command.Parameters.AddWithValue(NpgsqlDbType.TimestampTz, (object?)nextAttemptAt ?? DBNull.Value);

        await command.ExecuteNonQueryAsync(cancellationToken);
    }

    /// <summary>Lists every delivery about one alert, in the order they were queued.</summary>
    /// <param name="alertId">The alert's ID.</param>
    /// <param name="viewer">
    /// Who reads them: deliveries to a person's own channel (ADR 0065) are listed only for that person;
    /// <see langword="null"/> lists none of them.
    /// </param>
    /// <param name="cancellationToken">Cancels the query.</param>
    /// <returns>The deliveries with their channel's name and kind.</returns>
    public async Task<IReadOnlyList<Delivery>> ListForAlertAsync(
        Guid alertId,
        Guid? viewer,
        CancellationToken cancellationToken)
    {
        await using var command = dataSource.CreateCommand(
            """
            SELECT d.id, d.event_id, d.channel_id, c.name, c.kind, d.state, d.attempts, d.next_attempt_at,
                   d.last_attempt_at, d.last_status, d.last_error, d.sent_at, d.notice, d.skip_reason
            FROM alerting.delivery d
            JOIN alerting.alert_event e ON e.id = d.event_id
            JOIN alerting.channel c ON c.id = d.channel_id
            WHERE e.alert_id = $1
              AND (c.owner_user_id IS NULL OR c.owner_user_id = $2)
            ORDER BY d.id
            """);
        command.Parameters.AddWithValue(alertId);
        AddViewer(command, viewer);

        return await ReadDeliveriesAsync(command, cancellationToken);
    }

    /// <summary>Lists every delivery about the alerts of an incident, in the order they were queued (ADR 0026).</summary>
    /// <param name="incidentId">The incident's ID.</param>
    /// <param name="viewer">
    /// Who reads them: deliveries to a person's own channel (ADR 0065) are listed only for that person;
    /// <see langword="null"/> lists none of them.
    /// </param>
    /// <param name="cancellationToken">Cancels the query.</param>
    /// <returns>The deliveries with their channel's name and kind.</returns>
    public async Task<IReadOnlyList<Delivery>> ListForIncidentAsync(
        Guid incidentId,
        Guid? viewer,
        CancellationToken cancellationToken)
    {
        await using var command = dataSource.CreateCommand(
            """
            SELECT d.id, d.event_id, d.channel_id, c.name, c.kind, d.state, d.attempts, d.next_attempt_at,
                   d.last_attempt_at, d.last_status, d.last_error, d.sent_at, d.notice, d.skip_reason
            FROM alerting.delivery d
            JOIN alerting.alert_event e ON e.id = d.event_id
            JOIN alerting.incident_alert ia ON ia.alert_id = e.alert_id
            JOIN alerting.channel c ON c.id = d.channel_id
            WHERE ia.incident_id = $1
              AND (c.owner_user_id IS NULL OR c.owner_user_id = $2)
            ORDER BY d.id
            """);
        command.Parameters.AddWithValue(incidentId);
        AddViewer(command, viewer);

        return await ReadDeliveriesAsync(command, cancellationToken);
    }

    /// <summary>
    /// Lists the messages about an incident itself, to channels set to one message per incident (ADR 0064), in the
    /// order they were queued.
    /// </summary>
    /// <param name="incidentId">The incident's ID.</param>
    /// <param name="viewer">
    /// Who reads them: deliveries to a person's own channel (ADR 0065) are listed only for that person;
    /// <see langword="null"/> lists none of them.
    /// </param>
    /// <param name="cancellationToken">Cancels the query.</param>
    /// <returns>The messages with their channel's name and kind.</returns>
    public async Task<IReadOnlyList<Delivery>> ListMessagesOfIncidentAsync(
        Guid incidentId,
        Guid? viewer,
        CancellationToken cancellationToken)
    {
        await using var command = dataSource.CreateCommand(
            """
            SELECT d.id, d.event_id, d.channel_id, c.name, c.kind, d.state, d.attempts, d.next_attempt_at,
                   d.last_attempt_at, d.last_status, d.last_error, d.sent_at, d.notice, d.skip_reason
            FROM alerting.delivery d
            JOIN alerting.channel c ON c.id = d.channel_id
            WHERE d.incident_id = $1
              AND (c.owner_user_id IS NULL OR c.owner_user_id = $2)
            ORDER BY d.id
            """);
        command.Parameters.AddWithValue(incidentId);
        AddViewer(command, viewer);

        return await ReadDeliveriesAsync(command, cancellationToken);
    }

    /// <summary>
    /// Summarises what every channel did over the last <paramref name="days"/> UTC days, today included.
    /// </summary>
    /// <param name="today">Today, in UTC.</param>
    /// <param name="days">How many days to cover.</param>
    /// <param name="cancellationToken">Cancels the query.</param>
    /// <returns>One entry per channel that has any delivery.</returns>
    public async Task<IReadOnlyDictionary<Guid, ChannelActivity>> GetActivityAsync(
        DateOnly today,
        int days,
        CancellationToken cancellationToken)
    {
        var first = today.AddDays(1 - days);
        var counts = new Dictionary<Guid, Dictionary<DateOnly, (int Sent, int Failed, int Skipped)>>();
        var latest = new Dictionary<Guid, (DateTimeOffset? At, string? Error, int? Status, DateTimeOffset? Next)>();

        await using (var command = dataSource.CreateCommand(
            """
            SELECT channel_id, day, sum(sent)::int, sum(failed)::int, sum(skipped)::int
            FROM (
                SELECT channel_id, (last_attempt_at AT TIME ZONE 'UTC')::date AS day,
                       count(*) FILTER (WHERE state = 1) AS sent,
                       count(*) FILTER (WHERE last_error IS NOT NULL) AS failed,
                       0 AS skipped
                FROM alerting.delivery
                WHERE last_attempt_at >= $1
                GROUP BY 1, 2
                UNION ALL
                -- A skipped message counts on the day it was due, or skipped once tried.
                SELECT channel_id, (next_attempt_at AT TIME ZONE 'UTC')::date, 0, 0, count(*)
                FROM alerting.delivery
                WHERE state = 3 AND next_attempt_at >= $1
                GROUP BY 1, 2) AS counted
            GROUP BY channel_id, day
            """))
        {
            command.Parameters.AddWithValue(new DateTimeOffset(first.ToDateTime(TimeOnly.MinValue), TimeSpan.Zero));

            await using var reader = await command.ExecuteReaderAsync(cancellationToken);

            while (await reader.ReadAsync(cancellationToken))
            {
                var channel = reader.GetGuid(0);

                if (!counts.TryGetValue(channel, out var byDay))
                {
                    counts[channel] = byDay = [];
                }

                byDay[reader.GetFieldValue<DateOnly>(1)] = (reader.GetInt32(2), reader.GetInt32(3), reader.GetInt32(4));
            }
        }

        // The most recent try of each channel, and its next retry if one is waiting.
        await using (var command = dataSource.CreateCommand(
            """
            SELECT DISTINCT ON (channel_id)
                   channel_id, last_attempt_at, last_error, last_status,
                   (SELECT min(next_attempt_at) FROM alerting.delivery waiting
                    WHERE waiting.channel_id = d.channel_id AND waiting.state = 0 AND waiting.attempts > 0)
            FROM alerting.delivery d
            WHERE last_attempt_at IS NOT NULL
            ORDER BY channel_id, last_attempt_at DESC, id DESC
            """))
        {
            await using var reader = await command.ExecuteReaderAsync(cancellationToken);

            while (await reader.ReadAsync(cancellationToken))
            {
                latest[reader.GetGuid(0)] = (
                    reader.GetFieldValue<DateTimeOffset>(1),
                    reader.IsDBNull(2) ? null : reader.GetString(2),
                    reader.IsDBNull(3) ? null : reader.GetInt32(3),
                    reader.IsDBNull(4) ? null : reader.GetFieldValue<DateTimeOffset>(4));
            }
        }

        var activity = new Dictionary<Guid, ChannelActivity>();

        foreach (var channel in counts.Keys.Union(latest.Keys))
        {
            var byDay = counts.GetValueOrDefault(channel) ?? [];
            var series = Enumerable.Range(0, days)
                .Select(offset => first.AddDays(offset))
                .Select(day =>
                {
                    var (sent, failed, skipped) = byDay.GetValueOrDefault(day);

                    return new DayActivity(day, sent, failed, skipped);
                })
                .ToList();
            var (at, error, status, next) = latest.GetValueOrDefault(channel);

            activity[channel] = new ChannelActivity(channel, series, at, error, status, next);
        }

        return activity;
    }

    // One row of the claim: an alert event's columns are null for a message about an incident.
    private static DueDelivery ReadDue(NpgsqlDataReader reader)
    {
        var channel = new NotificationChannel(
            Id: reader.GetGuid(19),
            Name: reader.GetString(20),
            Kind: (ChannelKind)reader.GetInt16(21),
            Enabled: reader.GetBoolean(22),
            SendCritical: reader.GetBoolean(23),
            SendWarning: reader.GetBoolean(24),
            SendResolved: reader.GetBoolean(25),
            WebhookUrlProtected: reader.IsDBNull(26) ? null : reader.GetString(26),
            WebhookUrlHint: reader.IsDBNull(27) ? null : reader.GetString(27),
            EmailRecipients: reader.IsDBNull(28) ? null : reader.GetFieldValue<string[]>(28),
            CreatedAt: reader.GetFieldValue<DateTimeOffset>(29),
            UpdatedAt: reader.GetFieldValue<DateTimeOffset>(30),
            Send: (ChannelSendMode)reader.GetInt16(37),
            WaitCriticalMinutes: reader.GetInt32(38) / 60,
            WaitWarningMinutes: reader.GetInt32(39) / 60,
            RemindHours: reader.GetInt32(40) / 3600);
        channel = ChannelStore.ReadRouting(reader, 41, channel);
        var incidentId = reader.IsDBNull(33) ? (Guid?)null : reader.GetGuid(33);
        var incidentNumber = reader.IsDBNull(34) ? (long?)null : reader.GetInt64(34);

        if (reader.IsDBNull(2))
        {
            return new DueDelivery(
                reader.GetInt64(0),
                reader.GetInt32(1),
                null,
                null,
                channel,
                incidentId,
                incidentNumber,
                Notice: (IncidentNotice)reader.GetInt16(36));
        }

        var alertEvent = new AlertEvent(
            reader.GetInt64(2),
            reader.GetGuid(3),
            (AlertEventKind)reader.GetInt16(4),
            (AlertSeverity)reader.GetInt16(5),
            reader.GetDouble(6),
            reader.GetFieldValue<DateTimeOffset>(7));
        var alert = new AlertState(
            Id: alertEvent.AlertId,
            Rule: reader.GetString(8),
            Environment: reader.IsDBNull(9) ? null : reader.GetString(9),
            Subject: AlertStore.ReadSubject(reader, kind: 31, name: 10, part: 32),
            Severity: (AlertSeverity)reader.GetInt16(11),
            Value: reader.GetDouble(12),
            Peak: reader.GetDouble(13),
            Threshold: reader.GetDouble(14),
            Window: TimeSpan.FromSeconds(reader.GetInt32(15)),
            OpenedAt: reader.GetFieldValue<DateTimeOffset>(16),
            UpdatedAt: reader.GetFieldValue<DateTimeOffset>(17),
            ResolvedAt: reader.IsDBNull(18) ? null : reader.GetFieldValue<DateTimeOffset>(18));

        return new DueDelivery(
            reader.GetInt64(0),
            reader.GetInt32(1),
            alertEvent,
            alert,
            channel,
            incidentId,
            incidentNumber,
            reader.GetBoolean(35));
    }

    // The incidents of claimed messages as they are now, each with every one of its alerts.
    private async Task<Dictionary<Guid, IncidentSnapshot>> ReadIncidentsAsync(
        IReadOnlyList<Guid> ids,
        CancellationToken cancellationToken)
    {
        var incidents = new List<Incident>();

        await using (var command = dataSource.CreateCommand(
            $"SELECT {IncidentStore.Columns} FROM alerting.incident WHERE id = ANY($1)"))
        {
            command.Parameters.AddWithValue(ids.ToArray());

            await using var reader = await command.ExecuteReaderAsync(cancellationToken);

            while (await reader.ReadAsync(cancellationToken))
            {
                incidents.Add(IncidentStore.ReadIncident(reader));
            }
        }

        var entries = await _alerts.ListForIncidentsAsync(ids, cancellationToken);
        var members = entries.ToLookup(member => member.IncidentId, member => member.Entry.Alert);
        var worst = entries.ToDictionary(member => member.Entry.Alert.Id, member => member.Entry.Worst);

        return incidents.ToDictionary(
            incident => incident.Id,
            incident => new IncidentSnapshot(incident, [.. members[incident.Id]], worst));
    }

    // Rows of the columns every list of deliveries selects, in their order.
    // The reader, as $2: only their own channel is listed of the channels people own; nobody's when null.
    private static void AddViewer(NpgsqlCommand command, Guid? viewer) =>
        command.Parameters.AddWithValue(NpgsqlDbType.Uuid, viewer is { } id ? id : (object)DBNull.Value);

    private static async Task<IReadOnlyList<Delivery>> ReadDeliveriesAsync(
        NpgsqlCommand command,
        CancellationToken cancellationToken)
    {
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);

        var deliveries = new List<Delivery>();

        while (await reader.ReadAsync(cancellationToken))
        {
            deliveries.Add(new Delivery(
                Id: reader.GetInt64(0),
                EventId: reader.IsDBNull(1) ? null : reader.GetInt64(1),
                ChannelId: reader.GetGuid(2),
                ChannelName: reader.GetString(3),
                ChannelKind: (ChannelKind)reader.GetInt16(4),
                State: (DeliveryState)reader.GetInt16(5),
                Attempts: reader.GetInt32(6),
                NextAttemptAt: reader.GetFieldValue<DateTimeOffset>(7),
                LastAttemptAt: reader.IsDBNull(8) ? null : reader.GetFieldValue<DateTimeOffset>(8),
                LastStatus: reader.IsDBNull(9) ? null : reader.GetInt32(9),
                LastError: reader.IsDBNull(10) ? null : reader.GetString(10),
                SentAt: reader.IsDBNull(11) ? null : reader.GetFieldValue<DateTimeOffset>(11),
                Notice: reader.IsDBNull(12) ? null : (IncidentNotice)reader.GetInt16(12),
                SkipReason: reader.IsDBNull(13) ? null : reader.GetString(13)));
        }

        return deliveries;
    }
}
