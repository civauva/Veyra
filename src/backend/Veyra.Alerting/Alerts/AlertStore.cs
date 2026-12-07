using System.Globalization;
using System.Text;
using Npgsql;
using NpgsqlTypes;
using Veyra.Alerting.Digest;
using Veyra.Alerting.Incidents;
using Veyra.Alerting.Notifications;
using Veyra.Alerting.Routing;
using Veyra.Core.Alerts;
using Veyra.Core.Security;

namespace Veyra.Alerting.Alerts;

/// <summary>
/// Reads and writes alerts in <c>alerting.alert</c>, with their history in <c>alerting.alert_event</c>. Other modules
/// read alerts through <see cref="IAlertStates"/>, one alert through <see cref="IAlertReader"/>, and their history
/// through <see cref="IAlertHistory"/>.
/// </summary>
/// <remarks>
/// Every change that is worth telling someone about queues its notifications in <c>alerting.delivery</c> in the same
/// transaction, so a change is never stored without its messages, or the other way round.
/// </remarks>
/// <param name="dataSource">The PostgreSQL connection pool.</param>
/// <param name="grouping">
/// Decides which incident a new alert joins (ADR 0026); without it, alerts group by their own block and its host only.
/// </param>
/// <param name="routing">
/// Who each channel is for (ADR 0065), read before each transaction that queues messages; without it, the channels are
/// read for every change and team and personal channels hear nothing, as in tests of this module alone.
/// </param>
internal sealed class AlertStore(
    NpgsqlDataSource dataSource,
    IncidentGrouping? grouping = null,
    ChannelRouting? routing = null)
    : IAlertStates, IAlertReader, IAlertHistory
{
    // The incident an alert belongs to, and that incident's number, for an alert row read from alerting.alert.
    private const string _incidentColumns =
        """
        (SELECT member.incident_id FROM alerting.incident_alert AS member
         WHERE member.alert_id = alerting.alert.id),
        (SELECT incident.number FROM alerting.incident_alert AS member
         JOIN alerting.incident AS incident ON incident.id = member.incident_id
         WHERE member.alert_id = alerting.alert.id)
        """;

    private readonly IncidentGrouping _grouping = grouping ?? IncidentGrouping.Alone;

    /// <summary>Who each channel is for, which the incident store reads too.</summary>
    public ChannelRouting Routing { get; } = routing ?? new ChannelRouting(dataSource);

    // Each event that opens, raises, or eases an alert starts a stretch that ends at the alert's next event; the
    // resolving event starts none. The window function sees every event of the alert before the join keeps some.
    private const string _spells =
        """
        SELECT alert.id, alert.environment, alert.block_kind, alert.block_name, alert.part, spell.severity,
               spell.at, spell.until
        FROM alerting.alert AS alert
        JOIN LATERAL (
            SELECT event.kind, event.severity, event.at,
                   lead(event.at) OVER (ORDER BY event.at, event.id) AS until
            FROM alerting.alert_event AS event
            WHERE event.alert_id = alert.id
        ) AS spell ON spell.kind <> 4
        WHERE alert.opened_at < $2 AND (alert.resolved_at IS NULL OR alert.resolved_at >= $1)
        """;

    // ReadAllAsync reads them in this order.
    private const string _columns =
        "id, rule, environment, block_name, severity, value, peak, threshold, window_seconds, opened_at, "
        + "updated_at, resolved_at, block_kind, part";

    // Channels told of every alert that count the alert at its level, each due when routing decided: after its wait for
    // that level, and for a Warning after its quiet hours (ADR 0064, ADR 0065). Channels set to one message per
    // incident hear of the incident instead. A log rule that names its channels sends only to them (ADR 0060
    // section 5).
    private const string _queueBySeverity =
        """
        WITH chosen AS (
            SELECT own.channel_id
            FROM alerting.alert_event AS event
            JOIN alerting.alert AS alert ON alert.id = event.alert_id
            JOIN alerting.log_rule_channel AS own ON alert.rule = 'log:' || own.rule_id::text
            WHERE event.id = $1
        )
        INSERT INTO alerting.delivery (event_id, channel_id, next_attempt_at)
        SELECT $1, due.channel_id, due.at
        FROM unnest($2::uuid[], $3::timestamptz[]) AS due(channel_id, at)
        JOIN alerting.channel channel ON channel.id = due.channel_id
        WHERE channel.enabled AND channel.send_mode = 2
          AND (NOT EXISTS (SELECT 1 FROM chosen) OR channel.id IN (SELECT channel_id FROM chosen))
        """;

    // Channels told of every alert whose audience hears of the alert ($2), that were told of it, and want to know
    // that it resolved: a message went, is retrying, or is due and about to go. Messages skipped because they were
    // still waiting told nobody. A channel told per incident since hears only the incident's resolution (ADR 0064).
    private const string _queueResolved =
        """
        INSERT INTO alerting.delivery (event_id, channel_id, next_attempt_at)
        SELECT $1, due.channel_id, due.at
        FROM unnest($3::uuid[], $4::timestamptz[]) AS due(channel_id, at)
        JOIN alerting.channel channel ON channel.id = due.channel_id
        WHERE channel.enabled
          AND channel.send_mode = 2
          AND channel.send_resolved
          AND EXISTS (
              SELECT 1
              FROM alerting.delivery told
              JOIN alerting.alert_event event ON event.id = told.event_id
              WHERE event.alert_id = $2 AND told.channel_id = channel.id AND told.state IN (0, 1))
        """;

    // The alert ($1) ended within the wait: its messages never tried and not yet due ($2) need not go.
    private const string _skipWaiting =
        """
        UPDATE alerting.delivery waiting
        SET state = 3, skip_reason = 'resolved within the wait'
        FROM alerting.alert_event event
        WHERE event.id = waiting.event_id AND event.alert_id = $1
          AND waiting.state = 0 AND waiting.attempts = 0 AND waiting.next_attempt_at > $2
        """;

    /// <summary>
    /// Stores a newly opened alert, its opened event, the notifications about it, and its place in an incident
    /// (ADR 0026). An alert that opens at advice is never notified and joins no incident (ADR 0061).
    /// </summary>
    /// <param name="alert">The alert, with no resolution time.</param>
    /// <param name="cancellationToken">Cancels the insert.</param>
    /// <returns>A task that completes when the alert is stored.</returns>
    /// <exception cref="PostgresException">The subject already has an open alert for the same rule.</exception>
    public async Task InsertAsync(AlertState alert, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(alert);

        var notifiable = alert.Severity >= AlertSeverity.Warning;

        // Read before the transaction, so a slow read of the series never holds the alert tables, and the transaction
        // decides who hears it from memory (ADR 0065).
        var links = notifiable ? await _grouping.LinksAsync(cancellationToken) : [];
        var routes = notifiable ? await Routing.CurrentAsync(cancellationToken) : [];

        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
        await using var transaction = await connection.BeginTransactionAsync(cancellationToken);

        await using (var command = new NpgsqlCommand(
            $"""
            INSERT INTO alerting.alert ({_columns}, peak_at, worst_severity)
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $10, $5)
            """,
            connection,
            transaction))
        {
            command.Parameters.AddWithValue(alert.Id);
            command.Parameters.AddWithValue(alert.Rule);
            command.Parameters.AddWithValue(NpgsqlDbType.Text, (object?)alert.Environment ?? DBNull.Value);
            command.Parameters.AddWithValue(alert.Subject.Name);
            command.Parameters.AddWithValue((short)alert.Severity);
            command.Parameters.AddWithValue(alert.Value);
            command.Parameters.AddWithValue(alert.Peak);
            command.Parameters.AddWithValue(alert.Threshold);
            command.Parameters.AddWithValue((int)alert.Window.TotalSeconds);
            command.Parameters.AddWithValue(alert.OpenedAt);
            command.Parameters.AddWithValue(alert.UpdatedAt);
            command.Parameters.AddWithValue(NpgsqlDbType.TimestampTz, (object?)alert.ResolvedAt ?? DBNull.Value);
            command.Parameters.AddWithValue(alert.Subject.KindName);
            command.Parameters.AddWithValue(NpgsqlDbType.Text, (object?)alert.Subject.Part ?? DBNull.Value);

            await command.ExecuteNonQueryAsync(cancellationToken);
        }

        var eventId = await AddEventAsync(
            transaction,
            alert.Id,
            AlertEventKind.Opened,
            alert.Severity,
            alert.Value,
            alert.OpenedAt,
            cancellationToken);

        if (notifiable)
        {
            await QueueAsync(
                transaction,
                eventId,
                IncidentRouting.AlertMessage(routes, alert, alert.Severity, alert.OpenedAt),
                cancellationToken);
            await IncidentStore.JoinAsync(
                transaction,
                alert,
                NotificationMessages.Headline(alert),
                links,
                _grouping.Window,
                _grouping.QuietPeriod,
                routes,
                cancellationToken);
        }

        await transaction.CommitAsync(cancellationToken);
    }

    /// <summary>
    /// Records a new measurement on an open alert. The peak only ever gets worse: higher, or lower for rules where
    /// less is worse (<see cref="AlertRules.LowerIsWorse"/>). A change of severity is recorded as an event; a rise to
    /// warning or critical also queues notifications. An alert that climbs from advice joins its incident then, as an
    /// alert that opens at warning does (ADR 0061).
    /// </summary>
    /// <param name="id">The alert's ID.</param>
    /// <param name="severity">The severity it has now.</param>
    /// <param name="value">The latest measurement.</param>
    /// <param name="threshold">The threshold of that severity.</param>
    /// <param name="updatedAt">The time of the measurement.</param>
    /// <param name="cancellationToken">Cancels the update.</param>
    /// <returns>A task that completes when the alert is updated.</returns>
    public async Task UpdateAsync(
        Guid id,
        AlertSeverity severity,
        double value,
        double threshold,
        DateTimeOffset updatedAt,
        CancellationToken cancellationToken)
    {
        // Who hears what is decided from memory, read before the transaction (ADR 0065).
        var routes = await Routing.CurrentAsync(cancellationToken);

        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
        await using var transaction = await connection.BeginTransactionAsync(cancellationToken);

        AlertState stored;
        AlertSeverity worstBefore;

        await using (var command = new NpgsqlCommand(
            $"SELECT {_columns}, worst_severity FROM alerting.alert WHERE id = $1 AND resolved_at IS NULL FOR UPDATE",
            connection,
            transaction))
        {
            command.Parameters.AddWithValue(id);

            await using var reader = await command.ExecuteReaderAsync(cancellationToken);

            if (!await reader.ReadAsync(cancellationToken))
            {
                return;
            }

            stored = Read(reader);
            worstBefore = (AlertSeverity)reader.GetInt16(14);
        }

        var before = stored.Severity;
        var lowerIsWorse = AlertRules.LowerIsWorse(stored.Rule);

        await using (var command = new NpgsqlCommand(
            """
            UPDATE alerting.alert
            SET severity = $2,
                worst_severity = greatest(worst_severity, $2),
                value = $3,
                peak_at = CASE WHEN (CASE WHEN $6 THEN $3 < peak ELSE $3 > peak END) THEN $5 ELSE peak_at END,
                peak = CASE WHEN $6 THEN least(peak, $3) ELSE greatest(peak, $3) END,
                threshold = $4,
                updated_at = $5
            WHERE id = $1
            """,
            connection,
            transaction))
        {
            command.Parameters.AddWithValue(id);
            command.Parameters.AddWithValue((short)severity);
            command.Parameters.AddWithValue(value);
            command.Parameters.AddWithValue(threshold);
            command.Parameters.AddWithValue(updatedAt);
            command.Parameters.AddWithValue(lowerIsWorse);

            await command.ExecuteNonQueryAsync(cancellationToken);
        }

        if (severity != before)
        {
            var kind = severity > before ? AlertEventKind.Escalated : AlertEventKind.Eased;
            var eventId = await AddEventAsync(transaction, id, kind, severity, value, updatedAt, cancellationToken);

            // Easing is history only: a message that things got a little better is noise in the middle of an alert.
            // Advice is never notified and joins no incident.
            if (kind == AlertEventKind.Escalated && severity >= AlertSeverity.Warning)
            {
                var now = stored with { Severity = severity, UpdatedAt = updatedAt };

                await QueueAsync(
                    transaction,
                    eventId,
                    IncidentRouting.AlertMessage(routes, now, severity, updatedAt),
                    cancellationToken);

                if (await IsGroupedAsync(transaction, id, cancellationToken))
                {
                    await IncidentStore.RaiseAsync(
                        transaction,
                        new IncidentMember(stored, worstBefore),
                        now,
                        routes,
                        cancellationToken);
                }
                else
                {
                    await JoinFromAdviceAsync(transaction, id, updatedAt, routes, cancellationToken);
                }
            }
        }

        await transaction.CommitAsync(cancellationToken);
    }

    /// <summary>
    /// Closes an open alert, records the resolved event, and tells the channels that heard of the alert. Its messages
    /// still waiting are skipped, and its incident becomes quiet when it was the last open alert (ADR 0064).
    /// </summary>
    /// <param name="id">The alert's ID.</param>
    /// <param name="value">The measurement that resolved it.</param>
    /// <param name="resolvedAt">The time of resolution.</param>
    /// <param name="cancellationToken">Cancels the update.</param>
    /// <returns>A task that completes when the alert is resolved.</returns>
    public async Task ResolveAsync(Guid id, double value, DateTimeOffset resolvedAt, CancellationToken cancellationToken)
    {
        // Who hears what is decided from memory, read before the transaction (ADR 0065).
        var routes = await Routing.CurrentAsync(cancellationToken);

        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
        await using var transaction = await connection.BeginTransactionAsync(cancellationToken);

        IncidentMember ended;

        await using (var command = new NpgsqlCommand(
            $"""
            UPDATE alerting.alert
            SET value = $2, updated_at = $3, resolved_at = $3
            WHERE id = $1 AND resolved_at IS NULL
            RETURNING {_columns}, worst_severity
            """,
            connection,
            transaction))
        {
            command.Parameters.AddWithValue(id);
            command.Parameters.AddWithValue(value);
            command.Parameters.AddWithValue(resolvedAt);

            await using var reader = await command.ExecuteReaderAsync(cancellationToken);

            if (!await reader.ReadAsync(cancellationToken))
            {
                return;
            }

            ended = new IncidentMember(Read(reader), (AlertSeverity)reader.GetInt16(14));
        }

        var eventId = await AddEventAsync(
            transaction,
            id,
            AlertEventKind.Resolved,
            ended.Alert.Severity,
            value,
            resolvedAt,
            cancellationToken);
        await SkipWaitingAsync(transaction, id, resolvedAt, cancellationToken);
        await QueueResolvedAsync(
            transaction,
            eventId,
            id,
            IncidentRouting.AlertEnded(routes, ended, resolvedAt),
            cancellationToken);
        await IncidentStore.QuietIfLastAsync(
            transaction,
            id,
            resolvedAt,
            _grouping.QuietPeriod,
            routes,
            cancellationToken);

        await transaction.CommitAsync(cancellationToken);
    }

    /// <summary>Returns one alert, open or resolved.</summary>
    /// <param name="id">The alert's ID.</param>
    /// <param name="cancellationToken">Cancels the query.</param>
    /// <returns>The alert, or <see langword="null"/> when there is none with this ID.</returns>
    public async Task<AlertState?> GetAsync(Guid id, CancellationToken cancellationToken)
    {
        await using var command = dataSource.CreateCommand($"SELECT {_columns} FROM alerting.alert WHERE id = $1");
        command.Parameters.AddWithValue(id);

        return (await ReadAllAsync(command, cancellationToken)).SingleOrDefault();
    }

    /// <summary>Returns when an alert reached its peak.</summary>
    /// <param name="id">The alert's ID.</param>
    /// <param name="cancellationToken">Cancels the query.</param>
    /// <returns>The time, or <see langword="null"/> for alerts opened before Veyra recorded it.</returns>
    public async Task<DateTimeOffset?> GetPeakAtAsync(Guid id, CancellationToken cancellationToken)
    {
        await using var command = dataSource.CreateCommand("SELECT peak_at FROM alerting.alert WHERE id = $1");
        command.Parameters.AddWithValue(id);

        return await command.ExecuteScalarAsync(cancellationToken) is DateTime peakAt
            ? new DateTimeOffset(peakAt, TimeSpan.Zero)
            : null;
    }

    /// <summary>Returns the history of one alert, oldest first.</summary>
    /// <param name="alertId">The alert's ID.</param>
    /// <param name="cancellationToken">Cancels the query.</param>
    /// <returns>The events, oldest first.</returns>
    public async Task<IReadOnlyList<AlertEvent>> ListEventsAsync(Guid alertId, CancellationToken cancellationToken)
    {
        await using var command = dataSource.CreateCommand(
            """
            SELECT id, alert_id, kind, severity, value, at, by_name
            FROM alerting.alert_event
            WHERE alert_id = $1
            ORDER BY at, id
            """);
        command.Parameters.AddWithValue(alertId);

        await using var reader = await command.ExecuteReaderAsync(cancellationToken);

        var events = new List<AlertEvent>();

        while (await reader.ReadAsync(cancellationToken))
        {
            events.Add(new AlertEvent(
                reader.GetInt64(0),
                reader.GetGuid(1),
                (AlertEventKind)reader.GetInt16(2),
                (AlertSeverity)reader.GetInt16(3),
                reader.GetDouble(4),
                reader.GetFieldValue<DateTimeOffset>(5),
                reader.IsDBNull(6) ? null : reader.GetString(6)));
        }

        return events;
    }

    /// <summary>
    /// Ends an open alert because someone ignored its line (ADR 0031): records the ignored event with their name and
    /// makes its incident quiet if it was its last open alert (ADR 0064). No message is queued, because nothing was
    /// fixed, and the messages still waiting are skipped.
    /// </summary>
    /// <param name="id">The alert's ID.</param>
    /// <param name="by">The name of the person who ignored it.</param>
    /// <param name="at">When it ended.</param>
    /// <param name="cancellationToken">Cancels the update.</param>
    /// <returns>A task that completes when the alert has ended; an alert already closed stays as it is.</returns>
    public async Task IgnoreAsync(Guid id, string by, DateTimeOffset at, CancellationToken cancellationToken)
    {
        // An incident that resolves at once tells its channels, decided from memory (ADR 0065).
        var routes = await Routing.CurrentAsync(cancellationToken);

        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
        await using var transaction = await connection.BeginTransactionAsync(cancellationToken);

        AlertSeverity severity;
        double value;

        await using (var command = new NpgsqlCommand(
            """
            UPDATE alerting.alert
            SET updated_at = $2, resolved_at = $2
            WHERE id = $1 AND resolved_at IS NULL
            RETURNING severity, value
            """,
            connection,
            transaction))
        {
            command.Parameters.AddWithValue(id);
            command.Parameters.AddWithValue(at);

            await using var reader = await command.ExecuteReaderAsync(cancellationToken);

            if (!await reader.ReadAsync(cancellationToken))
            {
                return;
            }

            severity = (AlertSeverity)reader.GetInt16(0);
            value = reader.GetDouble(1);
        }

        await AddEventAsync(transaction, id, AlertEventKind.Ignored, severity, value, at, cancellationToken, by);
        await SkipWaitingAsync(transaction, id, at, cancellationToken);
        await IncidentStore.QuietIfLastAsync(transaction, id, at, _grouping.QuietPeriod, routes, cancellationToken);

        await transaction.CommitAsync(cancellationToken);
    }

    /// <summary>Lists the open alerts of one rule on one block, every part of it.</summary>
    /// <param name="rule">The rule's name.</param>
    /// <param name="kind">The kind of block.</param>
    /// <param name="name">The block's name.</param>
    /// <param name="cancellationToken">Cancels the query.</param>
    /// <returns>The open alerts, in no particular order.</returns>
    public async Task<IReadOnlyList<AlertState>> ListOpenOfRuleAndBlockAsync(
        string rule,
        AlertBlockKind kind,
        string name,
        CancellationToken cancellationToken)
    {
        await using var command = dataSource.CreateCommand(
            $"""
            SELECT {_columns}
            FROM alerting.alert
            WHERE rule = $1 AND block_kind = $2 AND block_name = $3 AND resolved_at IS NULL
            """);
        command.Parameters.AddWithValue(rule);
        command.Parameters.AddWithValue(AlertSubject.KindNameOf(kind));
        command.Parameters.AddWithValue(name);

        return await ReadAllAsync(command, cancellationToken);
    }

    /// <summary>Lists the open alerts of every alert rule on a log query (ADR 0060 section 5).</summary>
    /// <param name="cancellationToken">Cancels the query.</param>
    /// <returns>The open alerts, in no particular order.</returns>
    public async Task<IReadOnlyList<AlertState>> ListOpenOfLogRulesAsync(CancellationToken cancellationToken)
    {
        await using var command = dataSource.CreateCommand(
            $"SELECT {_columns} FROM alerting.alert WHERE rule LIKE 'log:%' AND resolved_at IS NULL");

        return await ReadAllAsync(command, cancellationToken);
    }

    /// <summary>Lists the open alerts of one rule.</summary>
    /// <param name="rule">The rule's name.</param>
    /// <param name="cancellationToken">Cancels the query.</param>
    /// <returns>The open alerts, in no particular order.</returns>
    public async Task<IReadOnlyList<AlertState>> ListOpenAsync(string rule, CancellationToken cancellationToken)
    {
        await using var command = dataSource.CreateCommand(
            $"SELECT {_columns} FROM alerting.alert WHERE rule = $1 AND resolved_at IS NULL");
        command.Parameters.AddWithValue(rule);

        return await ReadAllAsync(command, cancellationToken);
    }

    /// <inheritdoc />
    public async Task<IReadOnlyList<AlertState>> ListAsync(
        DateTimeOffset resolvedSince,
        CancellationToken cancellationToken)
    {
        await using var command = dataSource.CreateCommand(
            $"SELECT {_columns} FROM alerting.alert WHERE resolved_at IS NULL OR resolved_at >= $1");
        command.Parameters.AddWithValue(resolvedSince);

        return await ReadAllAsync(command, cancellationToken);
    }

    /// <summary>
    /// Lists one page of alerts that were open at some time in a period, newest first, for the Alerts screen.
    /// </summary>
    /// <param name="query">The period, the filters, and where the page starts.</param>
    /// <param name="cancellationToken">Cancels the query.</param>
    /// <returns>The page, with a cursor to the next one when there is more.</returns>
    public async Task<AlertPage> ListPageAsync(AlertListQuery query, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(query);

        await using var command = dataSource.CreateCommand();

        string Parameter(object value)
        {
            command.Parameters.Add(new NpgsqlParameter { Value = value });

            return $"${command.Parameters.Count}";
        }

        var sql = new StringBuilder(
            $"""
            SELECT {_columns}, worst_severity, peak_at, {_incidentColumns}
            FROM alerting.alert
            WHERE {Overlaps(query.From, query.To, Parameter)}
            """);

        if (query.Open is { } open)
        {
            sql.Append(open ? " AND resolved_at IS NULL" : " AND resolved_at IS NOT NULL");
        }

        if (query.Rules is { Count: > 0 } rules)
        {
            sql.Append(CultureInfo.InvariantCulture, $" AND rule = ANY({Parameter(rules.ToArray())})");
        }

        if (query.Severity is { } severity)
        {
            sql.Append(CultureInfo.InvariantCulture, $" AND worst_severity = {Parameter((short)severity)}");
        }

        if (query.Environments is { } environments)
        {
            sql.Append(CultureInfo.InvariantCulture, $" AND environment = ANY({Parameter(environments.ToArray())})");
        }

        if (query.Kind is { } kind)
        {
            sql.Append(CultureInfo.InvariantCulture, $" AND block_kind = {Parameter(AlertSubject.KindNameOf(kind))}");
        }

        AppendBlocks(sql, query.Blocks, Parameter);

        if (!string.IsNullOrWhiteSpace(query.Block))
        {
            var pattern = Parameter("%" + EscapeLike(query.Block.Trim()) + "%");
            sql.Append(CultureInfo.InvariantCulture, $" AND (block_name ILIKE {pattern} OR part ILIKE {pattern})");
        }

        if (query.Name is { } name)
        {
            sql.Append(CultureInfo.InvariantCulture, $" AND block_name = {Parameter(name)}");
        }

        if (query.Part is { } part)
        {
            sql.Append(CultureInfo.InvariantCulture, $" AND part = {Parameter(part)}");
        }

        // One day of the period (ADR 0058): the alerts that opened on it, as the summary counts them per day.
        if (query.OpenedFrom is { } openedFrom)
        {
            sql.Append(CultureInfo.InvariantCulture, $" AND opened_at >= {Parameter(openedFrom)}");
        }

        if (query.OpenedBefore is { } openedBefore)
        {
            sql.Append(CultureInfo.InvariantCulture, $" AND opened_at < {Parameter(openedBefore)}");
        }

        if (query.After is { } after)
        {
            if (query.WorstFirst)
            {
                var level = Parameter((short)(after.Severity ?? AlertSeverity.Critical));
                sql.Append(
                    CultureInfo.InvariantCulture,
                    $" AND (severity < {level} OR (severity = {level}"
                    + $" AND (opened_at, id) > ({Parameter(after.OpenedAt)}, {Parameter(after.Id)})))");
            }
            else
            {
                sql.Append(
                    CultureInfo.InvariantCulture,
                    $" AND (opened_at, id) < ({Parameter(after.OpenedAt)}, {Parameter(after.Id)})");
            }
        }

        // One more than the page, to know whether another page follows.
        var order = query.WorstFirst ? "severity DESC, opened_at, id" : "opened_at DESC, id DESC";
        sql.Append(
            CultureInfo.InvariantCulture,
            $" ORDER BY {order} LIMIT {Parameter(query.Limit + 1)}");
        command.CommandText = sql.ToString();

        await using var reader = await command.ExecuteReaderAsync(cancellationToken);

        var entries = new List<AlertListEntry>();

        while (await reader.ReadAsync(cancellationToken))
        {
            entries.Add(ReadEntry(reader));
        }

        if (entries.Count <= query.Limit)
        {
            return new AlertPage(entries, null);
        }

        var page = entries.Take(query.Limit).ToList();
        var last = page[^1].Alert;

        return new AlertPage(
            page,
            new AlertCursor(last.OpenedAt, last.Id, query.WorstFirst ? last.Severity : null));
    }

    /// <summary>
    /// Lists every alert that was open at some time in a period, reduced to what the Alerts screen counts.
    /// </summary>
    /// <param name="from">The start of the period.</param>
    /// <param name="to">The end of the period.</param>
    /// <param name="environments">Only alerts of these environments; <see langword="null"/> for all.</param>
    /// <param name="blocks">Only alerts about these blocks (ADR 0047); <see langword="null"/> for every one.</param>
    /// <param name="cancellationToken">Cancels the query.</param>
    /// <returns>The alerts, in no particular order.</returns>
    public async Task<IReadOnlyList<AlertSpan>> ListSpansAsync(
        DateTimeOffset from,
        DateTimeOffset to,
        IReadOnlyList<string>? environments,
        VisibleBlocks? blocks,
        CancellationToken cancellationToken)
    {
        await using var command = dataSource.CreateCommand();

        string Parameter(object value)
        {
            command.Parameters.Add(new NpgsqlParameter { Value = value });

            return $"${command.Parameters.Count}";
        }

        var sql = new StringBuilder(
            $"""
            SELECT rule, severity, worst_severity, opened_at, resolved_at
            FROM alerting.alert
            WHERE {Overlaps(from, to, Parameter)}
            """);

        if (environments is not null)
        {
            sql.Append(CultureInfo.InvariantCulture, $" AND environment = ANY({Parameter(environments.ToArray())})");
        }

        AppendBlocks(sql, blocks, Parameter);

        command.CommandText = sql.ToString();

        await using var reader = await command.ExecuteReaderAsync(cancellationToken);

        var spans = new List<AlertSpan>();

        while (await reader.ReadAsync(cancellationToken))
        {
            spans.Add(new AlertSpan(
                reader.GetString(0),
                (AlertSeverity)reader.GetInt16(1),
                (AlertSeverity)reader.GetInt16(2),
                reader.GetFieldValue<DateTimeOffset>(3),
                reader.IsDBNull(4) ? null : reader.GetFieldValue<DateTimeOffset>(4)));
        }

        return spans;
    }

    /// <inheritdoc />
    public async Task<IReadOnlyList<AlertSpell>> ListSpellsAsync(
        DateTimeOffset periodStart,
        DateTimeOffset periodEnd,
        CancellationToken cancellationToken)
    {
        await using var command = dataSource.CreateCommand(_spells);
        command.Parameters.AddWithValue(periodStart);
        command.Parameters.AddWithValue(periodEnd);

        await using var reader = await command.ExecuteReaderAsync(cancellationToken);

        var spells = new List<AlertSpell>();

        while (await reader.ReadAsync(cancellationToken))
        {
            spells.Add(new AlertSpell(
                reader.GetGuid(0),
                reader.IsDBNull(1) ? null : reader.GetString(1),
                ReadSubject(reader, kind: 2, name: 3, part: 4),
                (AlertSeverity)reader.GetInt16(5),
                reader.GetFieldValue<DateTimeOffset>(6),
                reader.IsDBNull(7) ? null : reader.GetFieldValue<DateTimeOffset>(7)));
        }

        return spells;
    }

    /// <summary>
    /// Reads the subject of an alert from a row. Kept here, next to the columns, for every query that reads alerts.
    /// </summary>
    /// <param name="reader">The row.</param>
    /// <param name="kind">The ordinal of <c>block_kind</c>.</param>
    /// <param name="name">The ordinal of <c>block_name</c>.</param>
    /// <param name="part">The ordinal of <c>part</c>.</param>
    /// <returns>The subject.</returns>
    public static AlertSubject ReadSubject(NpgsqlDataReader reader, int kind, int name, int part)
    {
        ArgumentNullException.ThrowIfNull(reader);

        return new AlertSubject(
            AlertSubject.TryParseKind(reader.GetString(kind), out var parsed) ? parsed : AlertBlockKind.Service,
            reader.GetString(name),
            reader.IsDBNull(part) ? null : reader.GetString(part));
    }

    /// <summary>
    /// Deletes alerts that resolved before the given time, with their events and deliveries. Open alerts are never
    /// deleted.
    /// </summary>
    /// <param name="before">The cut-off time.</param>
    /// <param name="cancellationToken">Cancels the delete.</param>
    /// <returns>How many alerts were deleted.</returns>
    public async Task<int> DeleteResolvedBeforeAsync(DateTimeOffset before, CancellationToken cancellationToken)
    {
        await using var command = dataSource.CreateCommand(
            "DELETE FROM alerting.alert WHERE resolved_at IS NOT NULL AND resolved_at < $1");
        command.Parameters.AddWithValue(before);

        var deleted = await command.ExecuteNonQueryAsync(cancellationToken);

        // Incidents share the alerts' retention (ADR 0026): one goes when the last of its alerts has gone.
        await IncidentStore.DeleteEmptyAsync(dataSource, cancellationToken);

        return deleted;
    }

    /// <summary>
    /// Counts each environment's alerts over a week, for the weekly digest (ADR 0037): those opened in it, how many of
    /// them reached critical, and those resolved in it, wherever they opened.
    /// </summary>
    /// <param name="from">The week's start, inclusive.</param>
    /// <param name="to">The week's end, exclusive.</param>
    /// <param name="cancellationToken">Cancels the query.</param>
    /// <returns>The counts, the environment with the most raised first.</returns>
    public async Task<IReadOnlyList<DigestAlertCount>> CountWeekAsync(
        DateTimeOffset from,
        DateTimeOffset to,
        CancellationToken cancellationToken)
    {
        await using var command = dataSource.CreateCommand(
            """
            SELECT environment,
                   count(*) FILTER (WHERE opened_at >= $1)::int,
                   count(*) FILTER (WHERE opened_at >= $1 AND worst_severity = 3)::int,
                   count(*) FILTER (WHERE resolved_at >= $1 AND resolved_at < $2)::int
            FROM alerting.alert
            WHERE opened_at < $2 AND (opened_at >= $1 OR (resolved_at >= $1 AND resolved_at < $2))
            GROUP BY environment
            ORDER BY 2 DESC, 4 DESC, environment NULLS LAST
            """);
        command.Parameters.AddWithValue(from);
        command.Parameters.AddWithValue(to);

        await using var reader = await command.ExecuteReaderAsync(cancellationToken);

        var counts = new List<DigestAlertCount>();

        while (await reader.ReadAsync(cancellationToken))
        {
            counts.Add(new DigestAlertCount(
                reader.IsDBNull(0) ? null : reader.GetString(0),
                reader.GetInt32(1),
                reader.GetInt32(2),
                reader.GetInt32(3)));
        }

        return counts;
    }

    /// <summary>Lists the open alerts that opened before a time, longest open first.</summary>
    /// <param name="before">The time; alerts opened after it are left out.</param>
    /// <param name="limit">The most alerts to list.</param>
    /// <param name="cancellationToken">Cancels the query.</param>
    /// <returns>The alerts.</returns>
    public async Task<IReadOnlyList<AlertState>> ListLongestOpenAsync(
        DateTimeOffset before,
        int limit,
        CancellationToken cancellationToken)
    {
        await using var command = dataSource.CreateCommand(
            $"""
            SELECT {_columns} FROM alerting.alert
            WHERE resolved_at IS NULL AND opened_at < $1
            ORDER BY opened_at, id
            LIMIT $2
            """);
        command.Parameters.AddWithValue(before);
        command.Parameters.AddWithValue(limit);

        return await ReadAllAsync(command, cancellationToken);
    }

    /// <summary>Lists the alerts of some incidents, as the alert list shows them, in the order they joined.</summary>
    /// <param name="incidentIds">The incidents.</param>
    /// <param name="cancellationToken">Cancels the query.</param>
    /// <returns>Each alert with the incident it belongs to.</returns>
    public async Task<IReadOnlyList<IncidentAlertEntry>> ListForIncidentsAsync(
        IReadOnlyCollection<Guid> incidentIds,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(incidentIds);

        if (incidentIds.Count == 0)
        {
            return [];
        }

        await using var command = dataSource.CreateCommand(
            $"""
            SELECT {_columns}, worst_severity, peak_at, {_incidentColumns}
            FROM alerting.alert
            JOIN alerting.incident_alert AS joined ON joined.alert_id = alerting.alert.id
            WHERE joined.incident_id = ANY($1)
            ORDER BY joined.joined_at, alerting.alert.id
            """);
        command.Parameters.AddWithValue(incidentIds.ToArray());

        await using var reader = await command.ExecuteReaderAsync(cancellationToken);

        var entries = new List<IncidentAlertEntry>();

        while (await reader.ReadAsync(cancellationToken))
        {
            var entry = ReadEntry(reader);
            entries.Add(new IncidentAlertEntry(entry.IncidentId!.Value, entry));
        }

        return entries;
    }

    /// <summary>Returns the incident an alert belongs to.</summary>
    /// <param name="alertId">The alert's ID.</param>
    /// <param name="cancellationToken">Cancels the query.</param>
    /// <returns>The incident's ID and number, or <see langword="null"/> when the alert belongs to none.</returns>
    public async Task<(Guid Id, long Number)?> GetIncidentOfAsync(Guid alertId, CancellationToken cancellationToken)
    {
        await using var command = dataSource.CreateCommand(
            """
            SELECT incident.id, incident.number
            FROM alerting.incident_alert AS member
            JOIN alerting.incident AS incident ON incident.id = member.incident_id
            WHERE member.alert_id = $1
            """);
        command.Parameters.AddWithValue(alertId);

        await using var reader = await command.ExecuteReaderAsync(cancellationToken);

        return await reader.ReadAsync(cancellationToken) ? (reader.GetGuid(0), reader.GetInt64(1)) : null;
    }

    /// <summary>Returns the history of every alert of an incident, oldest first.</summary>
    /// <param name="incidentId">The incident's ID.</param>
    /// <param name="cancellationToken">Cancels the query.</param>
    /// <returns>The events, oldest first.</returns>
    public async Task<IReadOnlyList<AlertEvent>> ListEventsOfIncidentAsync(
        Guid incidentId,
        CancellationToken cancellationToken)
    {
        await using var command = dataSource.CreateCommand(
            """
            SELECT event.id, event.alert_id, event.kind, event.severity, event.value, event.at
            FROM alerting.alert_event AS event
            JOIN alerting.incident_alert AS member ON member.alert_id = event.alert_id
            WHERE member.incident_id = $1
            ORDER BY event.at, event.id
            """);
        command.Parameters.AddWithValue(incidentId);

        await using var reader = await command.ExecuteReaderAsync(cancellationToken);

        var events = new List<AlertEvent>();

        while (await reader.ReadAsync(cancellationToken))
        {
            events.Add(new AlertEvent(
                reader.GetInt64(0),
                reader.GetGuid(1),
                (AlertEventKind)reader.GetInt16(2),
                (AlertSeverity)reader.GetInt16(3),
                reader.GetDouble(4),
                reader.GetFieldValue<DateTimeOffset>(5)));
        }

        return events;
    }

    // Whether the alert is in an incident: it is unless it has only ever been advice.
    private static async Task<bool> IsGroupedAsync(
        NpgsqlTransaction transaction,
        Guid alertId,
        CancellationToken cancellationToken)
    {
        await using var command = new NpgsqlCommand(
            "SELECT EXISTS (SELECT 1 FROM alerting.incident_alert WHERE alert_id = $1)",
            transaction.Connection,
            transaction);
        command.Parameters.AddWithValue(alertId);

        return await command.ExecuteScalarAsync(cancellationToken) is true;
    }

    // An alert that was advice until now is grouped as if it opened now: the time it climbed is when it began to need
    // someone, so that is when related alerts are looked for, and when it joins.
    private async Task JoinFromAdviceAsync(
        NpgsqlTransaction transaction,
        Guid alertId,
        DateTimeOffset at,
        IReadOnlyList<ChannelRoute> routes,
        CancellationToken cancellationToken)
    {
        AlertState alert;

        await using (var command = new NpgsqlCommand(
            $"SELECT {_columns} FROM alerting.alert WHERE id = $1",
            transaction.Connection,
            transaction))
        {
            command.Parameters.AddWithValue(alertId);

            await using var reader = await command.ExecuteReaderAsync(cancellationToken);

            if (!await reader.ReadAsync(cancellationToken))
            {
                return;
            }

            alert = Read(reader);
        }

        // Rare: only a climb from advice reads the links inside the transaction, and it holds this alert's row alone.
        var links = await _grouping.LinksAsync(cancellationToken);
        var grouped = alert with { OpenedAt = at };

        await IncidentStore.JoinAsync(
            transaction,
            grouped,
            NotificationMessages.Headline(grouped),
            links,
            _grouping.Window,
            _grouping.QuietPeriod,
            routes,
            cancellationToken);
    }

    private static async Task<long> AddEventAsync(
        NpgsqlTransaction transaction,
        Guid alertId,
        AlertEventKind kind,
        AlertSeverity severity,
        double value,
        DateTimeOffset at,
        CancellationToken cancellationToken,
        string? by = null)
    {
        await using var command = new NpgsqlCommand(
            """
            INSERT INTO alerting.alert_event (alert_id, kind, severity, value, at, by_name)
            VALUES ($1, $2, $3, $4, $5, $6)
            RETURNING id
            """,
            transaction.Connection,
            transaction);
        command.Parameters.AddWithValue(alertId);
        command.Parameters.AddWithValue((short)kind);
        command.Parameters.AddWithValue((short)severity);
        command.Parameters.AddWithValue(value);
        command.Parameters.AddWithValue(at);
        command.Parameters.AddWithValue(NpgsqlDbType.Text, (object?)by ?? DBNull.Value);

        return (long)(await command.ExecuteScalarAsync(cancellationToken))!;
    }

    private static async Task SkipWaitingAsync(
        NpgsqlTransaction transaction,
        Guid alertId,
        DateTimeOffset at,
        CancellationToken cancellationToken)
    {
        await using var command = new NpgsqlCommand(_skipWaiting, transaction.Connection, transaction);
        command.Parameters.AddWithValue(alertId);
        command.Parameters.AddWithValue(at);

        await command.ExecuteNonQueryAsync(cancellationToken);
    }

    // The channels routing chose, each with its due time, as two arrays the queueing SQL unnests.
    private static async Task QueueAsync(
        NpgsqlTransaction transaction,
        long eventId,
        IReadOnlyList<ChannelDue> dues,
        CancellationToken cancellationToken)
    {
        if (dues.Count == 0)
        {
            return;
        }

        await using var command = new NpgsqlCommand(_queueBySeverity, transaction.Connection, transaction);
        command.Parameters.AddWithValue(eventId);
        command.Parameters.AddWithValue(dues.Select(due => due.ChannelId).ToArray());
        command.Parameters.AddWithValue(dues.Select(due => due.At).ToArray());

        await command.ExecuteNonQueryAsync(cancellationToken);
    }

    private static async Task QueueResolvedAsync(
        NpgsqlTransaction transaction,
        long eventId,
        Guid alertId,
        IReadOnlyList<ChannelDue> dues,
        CancellationToken cancellationToken)
    {
        if (dues.Count == 0)
        {
            return;
        }

        await using var command = new NpgsqlCommand(_queueResolved, transaction.Connection, transaction);
        command.Parameters.AddWithValue(eventId);
        command.Parameters.AddWithValue(alertId);
        command.Parameters.AddWithValue(dues.Select(due => due.ChannelId).ToArray());
        command.Parameters.AddWithValue(dues.Select(due => due.At).ToArray());

        await command.ExecuteNonQueryAsync(cancellationToken);
    }

    /// <summary>
    /// Reads the alerts of an incident with the worst level each reached, in the transaction that changes it, so who
    /// hears the change is decided from them (ADR 0065).
    /// </summary>
    /// <param name="transaction">The transaction that changes the incident.</param>
    /// <param name="incidentId">The incident.</param>
    /// <param name="cancellationToken">Cancels the query.</param>
    /// <returns>Its alerts, in the order they joined.</returns>
    public static async Task<IReadOnlyList<IncidentMember>> ReadMembersAsync(
        NpgsqlTransaction transaction,
        Guid incidentId,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(transaction);

        await using var command = new NpgsqlCommand(
            $"""
            SELECT {_columns}, worst_severity
            FROM alerting.alert
            JOIN alerting.incident_alert AS member ON member.alert_id = alerting.alert.id
            WHERE member.incident_id = $1
            ORDER BY member.joined_at, alerting.alert.id
            """,
            transaction.Connection,
            transaction);
        command.Parameters.AddWithValue(incidentId);

        await using var reader = await command.ExecuteReaderAsync(cancellationToken);
        var members = new List<IncidentMember>();

        while (await reader.ReadAsync(cancellationToken))
        {
            members.Add(new IncidentMember(Read(reader), (AlertSeverity)reader.GetInt16(14)));
        }

        return members;
    }

    private static async Task<IReadOnlyList<AlertState>> ReadAllAsync(
        NpgsqlCommand command,
        CancellationToken cancellationToken)
    {
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);

        var alerts = new List<AlertState>();

        while (await reader.ReadAsync(cancellationToken))
        {
            alerts.Add(Read(reader));
        }

        return alerts;
    }

    // One row of _columns.
    private static AlertState Read(NpgsqlDataReader reader) => new(
        Id: reader.GetGuid(0),
        Rule: reader.GetString(1),
        Environment: reader.IsDBNull(2) ? null : reader.GetString(2),
        Subject: ReadSubject(reader, kind: 12, name: 3, part: 13),
        Severity: (AlertSeverity)reader.GetInt16(4),
        Value: reader.GetDouble(5),
        Peak: reader.GetDouble(6),
        Threshold: reader.GetDouble(7),
        Window: TimeSpan.FromSeconds(reader.GetInt32(8)),
        OpenedAt: reader.GetFieldValue<DateTimeOffset>(9),
        UpdatedAt: reader.GetFieldValue<DateTimeOffset>(10),
        ResolvedAt: reader.IsDBNull(11) ? null : reader.GetFieldValue<DateTimeOffset>(11));

    // One row of _columns, worst_severity, peak_at, and _incidentColumns.
    private static AlertListEntry ReadEntry(NpgsqlDataReader reader) => new(
        Read(reader),
        (AlertSeverity)reader.GetInt16(14),
        reader.IsDBNull(15) ? null : reader.GetFieldValue<DateTimeOffset>(15),
        reader.IsDBNull(16) ? null : reader.GetGuid(16),
        reader.IsDBNull(17) ? null : reader.GetInt64(17));

    // Open at some time in the period: opened before it ended, and not resolved before it started.
    // Only alerts about the blocks a person sees (ADR 0047), by the kind, environment, and name of their subject, or
    // of an environment one of their teams sees whole.
    private static void AppendBlocks(StringBuilder sql, VisibleBlocks? blocks, Func<object, string> parameter)
    {
        if (blocks is not null)
        {
            sql.Append(
                CultureInfo.InvariantCulture,
                $" AND ((block_kind || ':' || coalesce(environment, '') || ':' || block_name)"
                + $" = ANY({parameter(blocks.NamedKeys.ToArray())})"
                + $" OR environment = ANY({parameter(blocks.EveryBlockOf.ToArray())}))");
        }
    }

    private static string Overlaps(DateTimeOffset from, DateTimeOffset to, Func<object, string> parameter) =>
        $"opened_at < {parameter(to)} AND (resolved_at IS NULL OR resolved_at >= {parameter(from)})";

    // The search box finds its text anywhere; % and _ in it are meant literally.
    private static string EscapeLike(string text) =>
        text.Replace("\\", "\\\\", StringComparison.Ordinal)
            .Replace("%", "\\%", StringComparison.Ordinal)
            .Replace("_", "\\_", StringComparison.Ordinal);
}
