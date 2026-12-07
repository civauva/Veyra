using System.Globalization;
using System.Text;
using Npgsql;
using NpgsqlTypes;
using Veyra.Alerting.Alerts;
using Veyra.Alerting.Notifications;
using Veyra.Alerting.Routing;
using Veyra.Core.Alerts;

namespace Veyra.Alerting.Incidents;

/// <summary>
/// Reads and writes incidents in <c>alerting.incident</c>, which alerts they group in <c>alerting.incident_alert</c>,
/// and what people did to them in <c>alerting.incident_event</c> (ADR 0026). Other modules read incidents through
/// <see cref="IIncidentReader"/>.
/// </summary>
/// <remarks>
/// The alert store groups an alert into its incident, and resolves the incident, in the transaction that changes the
/// alert, through the static methods here. So an alert is never stored without its incident.
/// </remarks>
/// <param name="dataSource">The PostgreSQL connection pool.</param>
/// <param name="alerts">The alerts, for the alerts of an incident.</param>
internal sealed class IncidentStore(NpgsqlDataSource dataSource, AlertStore alerts) : IIncidentReader
{
    /// <summary>The columns of an incident, in the order <see cref="ReadIncident"/> reads them.</summary>
    public const string Columns =
        "id, number, environment, title, severity, state, opened_at, acknowledged_at, acknowledged_by_id, "
        + "acknowledged_by_name, resolved_at, updated_at, quiet_since, first_title";

    // Grouping reads the open incidents and then joins or opens one; two runs doing it at once could each open an
    // incident for related alerts. This lock, held to the end of the transaction, lets them take turns.
    private const long _groupingLock = 0x5665_7972_6100_0026;

    /// <summary>
    /// Puts a newly opened alert into an incident, in the alert's own transaction: an open incident of its environment
    /// with an alert on a related block that opened within the window, a quiet one with a related alert whenever it
    /// opened (ADR 0064), or a new one. Queues what the per incident channels hear of it.
    /// </summary>
    /// <param name="transaction">The transaction that inserts the alert.</param>
    /// <param name="alert">The alert, already inserted.</param>
    /// <param name="title">The alert's headline, as notifications word it.</param>
    /// <param name="links">Which blocks run on which hosts.</param>
    /// <param name="window">How long before the alert a related alert may have opened.</param>
    /// <param name="quiet">How long a quiet incident waits before it resolves, taking related alerts meanwhile.</param>
    /// <param name="routes">Who each channel is for, read before the transaction (ADR 0065).</param>
    /// <param name="cancellationToken">Cancels the writes.</param>
    /// <returns>The incident the alert is in now.</returns>
    public static async Task<Guid> JoinAsync(
        NpgsqlTransaction transaction,
        AlertState alert,
        string title,
        IReadOnlyList<BlockLink> links,
        TimeSpan window,
        TimeSpan quiet,
        IReadOnlyList<ChannelRoute> routes,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(transaction);
        ArgumentNullException.ThrowIfNull(alert);

        var connection = transaction.Connection!;

        await LockGroupingAsync(transaction, cancellationToken);

        var candidates = new List<IncidentCandidate>();

        // The unresolved incidents of an environment are few, and their alerts of the window fewer. A quiet incident
        // offers every alert it had, because a related alert joins it whenever that alert opened.
        await using (var command = new NpgsqlCommand(
            """
            SELECT incident.id, incident.severity, alert.block_kind, alert.block_name, alert.part, alert.opened_at,
                   incident.quiet_since
            FROM alerting.incident AS incident
            JOIN alerting.incident_alert AS member ON member.incident_id = incident.id
            JOIN alerting.alert AS alert ON alert.id = member.alert_id
            WHERE incident.state <> 'resolved'
              AND incident.environment IS NOT DISTINCT FROM $1
              AND (alert.opened_at >= $2 OR incident.quiet_since IS NOT NULL)
              AND alert.id <> $3
            """,
            connection,
            transaction))
        {
            command.Parameters.AddWithValue(NpgsqlDbType.Text, (object?)alert.Environment ?? DBNull.Value);
            command.Parameters.AddWithValue(alert.OpenedAt - window);
            command.Parameters.AddWithValue(alert.Id);

            await using var reader = await command.ExecuteReaderAsync(cancellationToken);

            while (await reader.ReadAsync(cancellationToken))
            {
                candidates.Add(new IncidentCandidate(
                    reader.GetGuid(0),
                    (AlertSeverity)reader.GetInt16(1),
                    AlertStore.ReadSubject(reader, kind: 2, name: 3, part: 4),
                    reader.GetFieldValue<DateTimeOffset>(5),
                    reader.IsDBNull(6) ? null : reader.GetFieldValue<DateTimeOffset>(6)));
            }
        }

        var incidentId = IncidentGrouping.Choose(alert, candidates, links, window, quiet);

        var joining = new IncidentMember(alert, alert.Severity);

        if (incidentId is { } joined)
        {
            // Read before the alert joins: whether it is news for a channel depends on what the channel heard so far.
            var others = await AlertStore.ReadMembersAsync(transaction, joined, cancellationToken);

            // A worse alert names the incident: its headline is what matters most now. An alert that joins a quiet
            // incident opens it again (ADR 0064).
            await using (var command = new NpgsqlCommand(
                """
                UPDATE alerting.incident
                SET title = CASE WHEN $2 > severity THEN $3 ELSE title END,
                    severity = greatest(severity, $2),
                    quiet_since = NULL,
                    updated_at = $4
                WHERE id = $1
                """,
                connection,
                transaction))
            {
                command.Parameters.AddWithValue(joined);
                command.Parameters.AddWithValue((short)alert.Severity);
                command.Parameters.AddWithValue(title);
                command.Parameters.AddWithValue(alert.OpenedAt);
                await command.ExecuteNonQueryAsync(cancellationToken);
            }

            await AddMemberAsync(transaction, alert, joined, cancellationToken);

            // Per channel (ADR 0065): the incident opens for a channel with the first alert that counts for it, and
            // becomes Critical for it with the first Critical that counts. Anything else is news for nobody: the next
            // message lists it.
            var dues = IncidentRouting.Joined(routes, joining, others, alert.OpenedAt);
            await IncidentOutbox.OpenedAsync(transaction, joined, dues.Opened, cancellationToken);
            await IncidentOutbox.BecameCriticalAsync(
                transaction,
                joined,
                dues.Critical,
                IncidentRouting.Counted(routes, others),
                cancellationToken);

            return joined;
        }

        joined = Guid.CreateVersion7(alert.OpenedAt);

        await using (var command = new NpgsqlCommand(
            """
            INSERT INTO alerting.incident
                (id, environment, title, first_title, severity, state, opened_at, updated_at)
            VALUES ($1, $2, $3, $3, $4, 'open', $5, $5)
            """,
            connection,
            transaction))
        {
            command.Parameters.AddWithValue(joined);
            command.Parameters.AddWithValue(NpgsqlDbType.Text, (object?)alert.Environment ?? DBNull.Value);
            command.Parameters.AddWithValue(title);
            command.Parameters.AddWithValue((short)alert.Severity);
            command.Parameters.AddWithValue(alert.OpenedAt);
            await command.ExecuteNonQueryAsync(cancellationToken);
        }

        await AddMemberAsync(transaction, alert, joined, cancellationToken);
        await IncidentOutbox.OpenedAsync(
            transaction,
            joined,
            IncidentRouting.Joined(routes, joining, [], alert.OpenedAt).Opened,
            cancellationToken);

        return joined;
    }

    /// <summary>
    /// Raises the severity of an alert's incident to the alert's, in the alert's own transaction. An alert that
    /// becomes Critical tells the channels it counts for, for which the incident was not Critical yet (ADR 0064,
    /// ADR 0065): the incident may already be Critical for everyone and only now be Critical for a team.
    /// </summary>
    /// <param name="transaction">The transaction that changes the alert.</param>
    /// <param name="before">The alert as it was, with the worst level it had reached.</param>
    /// <param name="after">The alert as it is now.</param>
    /// <param name="routes">Who each channel is for, read before the transaction.</param>
    /// <param name="cancellationToken">Cancels the update.</param>
    /// <returns>A task that completes when the incident is up to date.</returns>
    public static async Task RaiseAsync(
        NpgsqlTransaction transaction,
        IncidentMember before,
        AlertState after,
        IReadOnlyList<ChannelRoute> routes,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(transaction);
        ArgumentNullException.ThrowIfNull(before);
        ArgumentNullException.ThrowIfNull(after);

        Guid? incidentId;

        await using (var command = new NpgsqlCommand(
            """
            UPDATE alerting.incident AS incident
            SET severity = greatest(incident.severity, $2),
                updated_at = CASE WHEN incident.severity < $2 THEN $3 ELSE incident.updated_at END
            FROM alerting.incident_alert AS member
            WHERE member.alert_id = $1 AND incident.id = member.incident_id
            RETURNING incident.id
            """,
            transaction.Connection,
            transaction))
        {
            command.Parameters.AddWithValue(after.Id);
            command.Parameters.AddWithValue((short)after.Severity);
            command.Parameters.AddWithValue(after.UpdatedAt);

            incidentId = await command.ExecuteScalarAsync(cancellationToken) as Guid?;
        }

        if (incidentId is not { } id || after.Severity != AlertSeverity.Critical)
        {
            return;
        }

        var others = (await AlertStore.ReadMembersAsync(transaction, id, cancellationToken))
            .Where(member => member.Alert.Id != after.Id)
            .ToList();
        var dues = IncidentRouting.Raised(routes, before, after, others, after.UpdatedAt);

        await IncidentOutbox.OpenedAsync(transaction, id, dues.Opened, cancellationToken);
        await IncidentOutbox.BecameCriticalAsync(
            transaction,
            id,
            dues.Critical,
            IncidentRouting.Counted(routes, others.Append(before)),
            cancellationToken);
    }

    // Tells the channels that were told of an incident that it resolved, each when routing says.
    private static async Task ResolvedAsync(
        NpgsqlTransaction transaction,
        Guid incidentId,
        DateTimeOffset at,
        IReadOnlyList<ChannelRoute> routes,
        CancellationToken cancellationToken)
    {
        var members = await AlertStore.ReadMembersAsync(transaction, incidentId, cancellationToken);

        await IncidentOutbox.ResolvedAsync(
            transaction,
            incidentId,
            IncidentRouting.Told(routes, members, at),
            IncidentRouting.Counted(routes, members),
            cancellationToken);
    }

    /// <summary>
    /// Makes an alert's incident quiet when the alert was its last open one, in the transaction that resolves or
    /// ignores the alert (ADR 0064). A quiet incident resolves once the quiet period has passed with no related alert;
    /// with no quiet period it resolves at once, and the channels that heard of it are told.
    /// </summary>
    /// <param name="transaction">The transaction that resolves or ignores the alert.</param>
    /// <param name="alertId">The alert, already ended.</param>
    /// <param name="at">When it ended.</param>
    /// <param name="quiet">How long the incident stays quiet before it resolves; zero resolves it now.</param>
    /// <param name="routes">Who each channel is for, read before the transaction.</param>
    /// <param name="cancellationToken">Cancels the update.</param>
    /// <returns>A task that completes when the incident is up to date.</returns>
    public static async Task QuietIfLastAsync(
        NpgsqlTransaction transaction,
        Guid alertId,
        DateTimeOffset at,
        TimeSpan quiet,
        IReadOnlyList<ChannelRoute> routes,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(transaction);

        await LockGroupingAsync(transaction, cancellationToken);

        var change = quiet > TimeSpan.Zero
            ? "quiet_since = $2, updated_at = $2"
            : "state = 'resolved', resolved_at = $2, updated_at = $2";
        Guid? ended;

        await using (var command = new NpgsqlCommand(
            $"""
            UPDATE alerting.incident AS incident
            SET {change}
            FROM alerting.incident_alert AS member
            WHERE member.alert_id = $1
              AND incident.id = member.incident_id
              AND incident.state <> 'resolved'
              AND incident.quiet_since IS NULL
              AND NOT EXISTS (
                  SELECT 1
                  FROM alerting.incident_alert AS other
                  JOIN alerting.alert AS alert ON alert.id = other.alert_id
                  WHERE other.incident_id = incident.id AND alert.resolved_at IS NULL)
            RETURNING incident.id
            """,
            transaction.Connection,
            transaction))
        {
            command.Parameters.AddWithValue(alertId);
            command.Parameters.AddWithValue(at);

            ended = await command.ExecuteScalarAsync(cancellationToken) as Guid?;
        }

        if (ended is { } incidentId && quiet <= TimeSpan.Zero)
        {
            await ResolvedAsync(transaction, incidentId, at, routes, cancellationToken);
        }
    }

    /// <summary>
    /// Resolves a quiet incident whose quiet period has passed, in the sweep's transaction for it (ADR 0064): it
    /// resolved when its quiet period ended. Its waiting messages are skipped and the channels that heard of it are
    /// told.
    /// </summary>
    /// <param name="transaction">The sweep's transaction for this incident.</param>
    /// <param name="incidentId">The incident.</param>
    /// <param name="now">The current time; an incident quiet for less than the quiet period stays quiet.</param>
    /// <param name="quiet">How long an incident stays quiet before it resolves.</param>
    /// <param name="routes">Who each channel is for, read before the transaction.</param>
    /// <param name="cancellationToken">Cancels the update.</param>
    /// <returns>
    /// <see langword="true"/> when it resolved; <see langword="false"/> when an alert joined it meanwhile, or it
    /// already resolved.
    /// </returns>
    public static async Task<bool> ResolveQuietAsync(
        NpgsqlTransaction transaction,
        Guid incidentId,
        DateTimeOffset now,
        TimeSpan quiet,
        IReadOnlyList<ChannelRoute> routes,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(transaction);

        // A related alert that opens takes the grouping lock to join a quiet incident; holding it here means the alert
        // either joined first and the incident is no longer quiet, or opens a new incident after this.
        await LockGroupingAsync(transaction, cancellationToken);

        DateTimeOffset resolvedAt;

        await using (var command = new NpgsqlCommand(
            """
            UPDATE alerting.incident
            SET state = 'resolved', resolved_at = quiet_since + $3, updated_at = quiet_since + $3, quiet_since = NULL
            WHERE id = $1 AND state <> 'resolved' AND quiet_since IS NOT NULL AND quiet_since + $3 <= $2
            RETURNING resolved_at
            """,
            transaction.Connection,
            transaction))
        {
            command.Parameters.AddWithValue(incidentId);
            command.Parameters.AddWithValue(now);
            command.Parameters.AddWithValue(quiet);

            if (await command.ExecuteScalarAsync(cancellationToken) is not DateTime resolved)
            {
                return false;
            }

            resolvedAt = new DateTimeOffset(resolved, TimeSpan.Zero);
        }

        await ResolvedAsync(transaction, incidentId, resolvedAt, routes, cancellationToken);

        return true;
    }

    /// <summary>
    /// Deletes the resolved incidents left without alerts, after retention deleted their alerts: incidents are kept as
    /// long as their alerts (ADR 0026).
    /// </summary>
    /// <param name="dataSource">The database.</param>
    /// <param name="cancellationToken">Cancels the delete.</param>
    /// <returns>How many incidents were deleted.</returns>
    public static async Task<int> DeleteEmptyAsync(NpgsqlDataSource dataSource, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(dataSource);

        await using var command = dataSource.CreateCommand(
            """
            DELETE FROM alerting.incident AS incident
            WHERE incident.state = 'resolved'
              AND NOT EXISTS (SELECT 1 FROM alerting.incident_alert AS member WHERE member.incident_id = incident.id)
            """);

        return await command.ExecuteNonQueryAsync(cancellationToken);
    }

    /// <summary>Returns one incident.</summary>
    /// <param name="id">The incident's ID.</param>
    /// <param name="cancellationToken">Cancels the query.</param>
    /// <returns>The incident, or <see langword="null"/> when there is none with this ID.</returns>
    public async Task<Incident?> FindAsync(Guid id, CancellationToken cancellationToken)
    {
        await using var command = dataSource.CreateCommand($"SELECT {Columns} FROM alerting.incident WHERE id = $1");
        command.Parameters.AddWithValue(id);

        await using var reader = await command.ExecuteReaderAsync(cancellationToken);

        return await reader.ReadAsync(cancellationToken) ? ReadIncident(reader) : null;
    }

    /// <inheritdoc />
    async Task<IncidentState?> IIncidentReader.GetAsync(Guid id, CancellationToken cancellationToken)
    {
        if (await FindAsync(id, cancellationToken) is not { } incident)
        {
            return null;
        }

        var members = await alerts.ListForIncidentsAsync([id], cancellationToken);

        return new IncidentState(
            incident.Id,
            incident.Number,
            incident.Environment,
            incident.OpenedAt,
            incident.ResolvedAt,
            [.. members.Select(member => member.Entry.Alert)],
            incident.Title,
            incident.AcknowledgedAt,
            incident.AcknowledgedByName,
            members.ToDictionary(
                member => member.Entry.Alert.Id,
                member => NotificationMessages.Headline(member.Entry.Alert)));
    }

    /// <inheritdoc />
    async Task<IReadOnlyDictionary<Guid, Guid>> IIncidentReader.ListOpenMembersAsync(
        CancellationToken cancellationToken)
    {
        // The partial index of the incidents that are not resolved finds them; their alerts come by the members index.
        await using var command = dataSource.CreateCommand(
            """
            SELECT member.alert_id, member.incident_id
            FROM alerting.incident AS incident
            JOIN alerting.incident_alert AS member ON member.incident_id = incident.id
            WHERE incident.state <> 'resolved'
            """);

        await using var reader = await command.ExecuteReaderAsync(cancellationToken);
        var members = new Dictionary<Guid, Guid>();

        while (await reader.ReadAsync(cancellationToken))
        {
            members[reader.GetGuid(0)] = reader.GetGuid(1);
        }

        return members;
    }

    /// <summary>
    /// Lists one page of incidents that were open at some time in a period: the open and acknowledged ones first, then
    /// the resolved ones, each the newest first.
    /// </summary>
    /// <param name="query">The period, the filters, and where the page starts.</param>
    /// <param name="cancellationToken">Cancels the query.</param>
    /// <returns>The page, with a cursor to the next one when there is more.</returns>
    public async Task<IncidentPage> ListPageAsync(IncidentListQuery query, CancellationToken cancellationToken)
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
            SELECT {Columns}
            FROM alerting.incident
            WHERE opened_at < {Parameter(query.To)} AND (resolved_at IS NULL OR resolved_at >= {Parameter(query.From)})
            """);

        if (query.Status is { } status)
        {
            sql.Append(CultureInfo.InvariantCulture, $" AND state = {Parameter(IncidentStates.NameOf(status))}");
        }

        if (query.Environments is { } environments)
        {
            sql.Append(CultureInfo.InvariantCulture, $" AND environment = ANY({Parameter(environments.ToArray())})");
        }

        // An incident is seen when any of its alerts is about a block the person sees (ADR 0047).
        if (query.Blocks is { } blocks)
        {
            sql.Append(
                CultureInfo.InvariantCulture,
                $"""
                 AND EXISTS (SELECT 1 FROM alerting.incident_alert AS member
                     JOIN alerting.alert AS a ON a.id = member.alert_id
                     WHERE member.incident_id = incident.id
                       AND ((a.block_kind || ':' || coalesce(a.environment, '') || ':' || a.block_name)
                               = ANY({Parameter(blocks.NamedKeys.ToArray())})
                           OR a.environment = ANY({Parameter(blocks.EveryBlockOf.ToArray())})))
                """);
        }

        if (query.After is { } after)
        {
            var resolved = Parameter(after.Resolved);
            sql.Append(
                CultureInfo.InvariantCulture,
                $" AND ((state = 'resolved') > {resolved} OR ((state = 'resolved') = {resolved}"
                + $" AND (opened_at, id) < ({Parameter(after.OpenedAt)}, {Parameter(after.Id)})))");
        }

        // One more than the page, to know whether another page follows.
        sql.Append(
            CultureInfo.InvariantCulture,
            $" ORDER BY (state = 'resolved'), opened_at DESC, id DESC LIMIT {Parameter(query.Limit + 1)}");
        command.CommandText = sql.ToString();

        var incidents = new List<Incident>();

        await using (var reader = await command.ExecuteReaderAsync(cancellationToken))
        {
            while (await reader.ReadAsync(cancellationToken))
            {
                incidents.Add(ReadIncident(reader));
            }
        }

        if (incidents.Count <= query.Limit)
        {
            return new IncidentPage(incidents, null);
        }

        var page = incidents.Take(query.Limit).ToList();
        var last = page[^1];

        return new IncidentPage(
            page,
            new IncidentCursor(last.Status == IncidentStatus.Resolved, last.OpenedAt, last.Id));
    }

    /// <summary>
    /// Records that someone is on an incident (ADR 0026). The channels a message about it went to hear who, and its
    /// waiting reminders are skipped (ADR 0064). Acknowledging an acknowledged incident changes nothing, so two people
    /// pressing the button at once do not fight.
    /// </summary>
    /// <param name="id">The incident's ID.</param>
    /// <param name="userId">Who acknowledges it; <see langword="null"/> when the caller has no user ID.</param>
    /// <param name="userName">Their name, as it shows on the incident.</param>
    /// <param name="at">When.</param>
    /// <param name="cancellationToken">Cancels the update.</param>
    /// <returns>The incident as it is now, or <see langword="null"/> when there is none with this ID.</returns>
    /// <exception cref="AlertingConflictException">The incident is resolved.</exception>
    public Task<Incident?> AcknowledgeAsync(
        Guid id,
        Guid? userId,
        string userName,
        DateTimeOffset at,
        CancellationToken cancellationToken) =>
        ChangeAsync(id, IncidentEventKind.Acknowledged, userId, userName, at, cancellationToken);

    /// <summary>Takes an acknowledgement back. An incident nobody acknowledged stays as it is.</summary>
    /// <param name="id">The incident's ID.</param>
    /// <param name="userId">Who takes it back; <see langword="null"/> when the caller has no user ID.</param>
    /// <param name="userName">Their name, as it shows on the timeline.</param>
    /// <param name="at">When.</param>
    /// <param name="cancellationToken">Cancels the update.</param>
    /// <returns>The incident as it is now, or <see langword="null"/> when there is none with this ID.</returns>
    /// <exception cref="AlertingConflictException">The incident is resolved.</exception>
    public Task<Incident?> UnacknowledgeAsync(
        Guid id,
        Guid? userId,
        string userName,
        DateTimeOffset at,
        CancellationToken cancellationToken) =>
        ChangeAsync(id, IncidentEventKind.Unacknowledged, userId, userName, at, cancellationToken);

    /// <summary>Lists what people did to an incident, oldest first.</summary>
    /// <param name="id">The incident's ID.</param>
    /// <param name="cancellationToken">Cancels the query.</param>
    /// <returns>The acknowledgements and their taking back.</returns>
    public async Task<IReadOnlyList<IncidentEvent>> ListEventsAsync(Guid id, CancellationToken cancellationToken)
    {
        await using var command = dataSource.CreateCommand(
            """
            SELECT kind, actor_name, at
            FROM alerting.incident_event
            WHERE incident_id = $1
            ORDER BY at, id
            """);
        command.Parameters.AddWithValue(id);

        await using var reader = await command.ExecuteReaderAsync(cancellationToken);

        var events = new List<IncidentEvent>();

        while (await reader.ReadAsync(cancellationToken))
        {
            events.Add(new IncidentEvent(
                (IncidentEventKind)reader.GetInt16(0),
                reader.GetString(1),
                reader.GetFieldValue<DateTimeOffset>(2)));
        }

        return events;
    }

    private async Task<Incident?> ChangeAsync(
        Guid id,
        IncidentEventKind kind,
        Guid? userId,
        string userName,
        DateTimeOffset at,
        CancellationToken cancellationToken)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(userName);

        // Who hears the acknowledgement is decided before the transaction, as for every change (ADR 0065).
        var routes = kind == IncidentEventKind.Acknowledged
            ? await alerts.Routing.CurrentAsync(cancellationToken)
            : [];

        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
        await using var transaction = await connection.BeginTransactionAsync(cancellationToken);

        Incident current;

        await using (var command = new NpgsqlCommand(
            $"SELECT {Columns} FROM alerting.incident WHERE id = $1 FOR UPDATE",
            connection,
            transaction))
        {
            command.Parameters.AddWithValue(id);

            await using var reader = await command.ExecuteReaderAsync(cancellationToken);

            if (!await reader.ReadAsync(cancellationToken))
            {
                return null;
            }

            current = ReadIncident(reader);
        }

        if (current.Status == IncidentStatus.Resolved)
        {
            throw new AlertingConflictException(
                $"{current.Key} is resolved; only an open incident can be acknowledged or have that taken back.");
        }

        var wanted = kind == IncidentEventKind.Acknowledged ? IncidentStatus.Acknowledged : IncidentStatus.Open;

        if (current.Status == wanted)
        {
            return current;
        }

        Incident changed;

        await using (var command = new NpgsqlCommand(
            $"""
            UPDATE alerting.incident
            SET state = $2, acknowledged_at = $3, acknowledged_by_id = $4, acknowledged_by_name = $5, updated_at = $6
            WHERE id = $1
            RETURNING {Columns}
            """,
            connection,
            transaction))
        {
            var acknowledged = kind == IncidentEventKind.Acknowledged;
            command.Parameters.AddWithValue(id);
            command.Parameters.AddWithValue(IncidentStates.NameOf(wanted));
            command.Parameters.AddWithValue(NpgsqlDbType.TimestampTz, acknowledged ? at : (object)DBNull.Value);
            command.Parameters.AddWithValue(
                NpgsqlDbType.Uuid,
                acknowledged && userId is { } user ? user : (object)DBNull.Value);
            command.Parameters.AddWithValue(NpgsqlDbType.Text, acknowledged ? userName : (object)DBNull.Value);
            command.Parameters.AddWithValue(at);

            await using var reader = await command.ExecuteReaderAsync(cancellationToken);
            await reader.ReadAsync(cancellationToken);
            changed = ReadIncident(reader);
        }

        if (kind == IncidentEventKind.Acknowledged)
        {
            var members = await AlertStore.ReadMembersAsync(transaction, id, cancellationToken);

            await IncidentOutbox.AcknowledgedAsync(
                transaction,
                id,
                IncidentRouting.Told(routes, members, at),
                IncidentRouting.Counted(routes, members),
                cancellationToken);
        }

        await using (var command = new NpgsqlCommand(
            """
            INSERT INTO alerting.incident_event (incident_id, kind, actor_id, actor_name, at)
            VALUES ($1, $2, $3, $4, $5)
            """,
            connection,
            transaction))
        {
            command.Parameters.AddWithValue(id);
            command.Parameters.AddWithValue((short)kind);
            command.Parameters.AddWithValue(NpgsqlDbType.Uuid, (object?)userId ?? DBNull.Value);
            command.Parameters.AddWithValue(userName);
            command.Parameters.AddWithValue(at);

            await command.ExecuteNonQueryAsync(cancellationToken);
        }

        await transaction.CommitAsync(cancellationToken);

        return changed;
    }

    // Grouping reads the open incidents and then joins or opens one, and ending an incident reads its alerts; this
    // lock, held to the end of the transaction, lets those take turns.
    private static async Task LockGroupingAsync(NpgsqlTransaction transaction, CancellationToken cancellationToken)
    {
        await using var command = new NpgsqlCommand(
            "SELECT pg_advisory_xact_lock($1)",
            transaction.Connection,
            transaction);
        command.Parameters.AddWithValue(_groupingLock);

        await command.ExecuteNonQueryAsync(cancellationToken);
    }

    private static async Task AddMemberAsync(
        NpgsqlTransaction transaction,
        AlertState alert,
        Guid incidentId,
        CancellationToken cancellationToken)
    {
        await using var command = new NpgsqlCommand(
            "INSERT INTO alerting.incident_alert (alert_id, incident_id, joined_at) VALUES ($1, $2, $3)",
            transaction.Connection,
            transaction);
        command.Parameters.AddWithValue(alert.Id);
        command.Parameters.AddWithValue(incidentId);
        command.Parameters.AddWithValue(alert.OpenedAt);

        await command.ExecuteNonQueryAsync(cancellationToken);
    }

    /// <summary>Reads one row of <see cref="Columns"/>.</summary>
    /// <param name="reader">The row.</param>
    /// <returns>The incident.</returns>
    public static Incident ReadIncident(NpgsqlDataReader reader) => new(
        Id: reader.GetGuid(0),
        Number: reader.GetInt64(1),
        Environment: reader.IsDBNull(2) ? null : reader.GetString(2),
        Title: reader.GetString(3),
        Severity: (AlertSeverity)reader.GetInt16(4),
        Status: IncidentStates.TryParse(reader.GetString(5), out var status) ? status : IncidentStatus.Open,
        OpenedAt: reader.GetFieldValue<DateTimeOffset>(6),
        AcknowledgedAt: reader.IsDBNull(7) ? null : reader.GetFieldValue<DateTimeOffset>(7),
        AcknowledgedById: reader.IsDBNull(8) ? null : reader.GetGuid(8),
        AcknowledgedByName: reader.IsDBNull(9) ? null : reader.GetString(9),
        ResolvedAt: reader.IsDBNull(10) ? null : reader.GetFieldValue<DateTimeOffset>(10),
        UpdatedAt: reader.GetFieldValue<DateTimeOffset>(11),
        QuietSince: reader.IsDBNull(12) ? null : reader.GetFieldValue<DateTimeOffset>(12),
        FirstTitle: reader.GetString(13));
}
