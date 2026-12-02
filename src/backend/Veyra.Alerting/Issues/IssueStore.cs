using System.Globalization;
using System.Text;
using Npgsql;
using NpgsqlTypes;

namespace Veyra.Alerting.Issues;

/// <summary>
/// Reads and writes issues in the alerting schema (VEY-98, ADR 0036): the issues, their errors per hour, their users
/// and routes, and the bookmark of the records read.
/// </summary>
/// <param name="dataSource">The PostgreSQL connection pool.</param>
/// <param name="clock">The time of a change.</param>
internal sealed class IssueStore(NpgsqlDataSource dataSource, TimeProvider clock)
{
    /// <summary>How long the errors per hour are kept.</summary>
    public static readonly TimeSpan HoursKept = TimeSpan.FromDays(30);

    /// <summary>How long an issue that is no longer seen is kept.</summary>
    public static readonly TimeSpan IssuesKept = TimeSpan.FromDays(90);

    /// <summary>The most parts of a window a trend has.</summary>
    public const int TrendPoints = 24;

    private const string _columns =
        "i.id, i.environment, i.fingerprint, i.service, i.type, i.function, i.message, i.first_seen, i.last_seen, "
        + "i.first_version, i.last_version, i.occurrences, i.state, i.state_changed_at, i.state_changed_by_name, "
        + "i.resolved_version, i.regressed_at, i.regressed_version";

    /// <summary>Reads the storage ID of the last record already added to the issues.</summary>
    /// <param name="cancellationToken">Cancels the read.</param>
    /// <returns>The ID; 0 before the first record.</returns>
    public async Task<long> BookmarkAsync(CancellationToken cancellationToken)
    {
        await using var command = dataSource.CreateCommand("SELECT last_log_id FROM alerting.issue_state");

        return (long)(await command.ExecuteScalarAsync(cancellationToken) ?? 0L);
    }

    /// <summary>
    /// Adds a batch of records to their issues, and moves the bookmark past them, in one transaction. A resolved issue
    /// with an error after it was resolved opens again as a regression; an ignored one stays ignored.
    /// </summary>
    /// <param name="sightings">What the batch adds to each issue.</param>
    /// <param name="from">The bookmark the batch was read after.</param>
    /// <param name="bookmark">The storage ID of the batch's last record.</param>
    /// <param name="cancellationToken">Cancels the write.</param>
    /// <returns>
    /// <see langword="false"/>, and nothing stored, when another run moved the bookmark since the batch was read.
    /// </returns>
    public async Task<bool> ApplyAsync(
        IReadOnlyList<IssueSighting> sightings,
        long from,
        long bookmark,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(sightings);

        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
        await using var transaction = await connection.BeginTransactionAsync(cancellationToken);

        // One writer at a time: a run that read the same batch waits here, then finds the bookmark moved and stores
        // nothing, so no record is counted twice.
        await using (var lockState = new NpgsqlCommand(
            "SELECT last_log_id FROM alerting.issue_state FOR UPDATE", connection, transaction))
        {
            if ((long)(await lockState.ExecuteScalarAsync(cancellationToken))! != from)
            {
                return false;
            }
        }

        var now = clock.GetUtcNow();

        foreach (var sighting in sightings)
        {
            var id = await UpsertIssueAsync(connection, transaction, sighting, now, cancellationToken);
            await AddDetailsAsync(connection, transaction, id, sighting, cancellationToken);
        }

        await using (var move = new NpgsqlCommand(
            "UPDATE alerting.issue_state SET last_log_id = $1", connection, transaction))
        {
            move.Parameters.AddWithValue(bookmark);
            await move.ExecuteNonQueryAsync(cancellationToken);
        }

        await transaction.CommitAsync(cancellationToken);

        return true;
    }

    /// <summary>Lists the issues seen in a window, those with the most errors in it first.</summary>
    /// <param name="query">The window and the filters.</param>
    /// <param name="cancellationToken">Cancels the query.</param>
    /// <returns>The issues with their figures of the window.</returns>
    public async Task<IReadOnlyList<IssueListItem>> ListAsync(IssueQuery query, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(query);

        await using var command = dataSource.CreateCommand();
        var where = new StringBuilder("i.last_seen >= $1 AND i.first_seen < $2");
        AddWindow(command, query.From, query.To);

        if (query.Environments is { } environments)
        {
            command.Parameters.AddWithValue(environments.ToArray());
            where.Append(CultureInfo.InvariantCulture, $" AND i.environment = ANY(${command.Parameters.Count})");
        }

        if (query.Service is { } service)
        {
            command.Parameters.AddWithValue(service);
            where.Append(CultureInfo.InvariantCulture, $" AND i.service = ${command.Parameters.Count}");
        }

        // The services a person sees (ADR 0047); an issue without an environment keeps an empty one.
        if (query.Blocks is { } blocks)
        {
            command.Parameters.AddWithValue(blocks.NamedKeys.ToArray());
            var keys = command.Parameters.Count;
            command.Parameters.AddWithValue(blocks.EveryBlockOf.ToArray());
            where.Append(
                CultureInfo.InvariantCulture,
                $" AND (('service:' || i.environment || ':' || i.service) = ANY(${keys})"
                + $" OR i.environment = ANY(${command.Parameters.Count}))");
        }

        if (query.State is { } state)
        {
            command.Parameters.AddWithValue(StateName(state));
            where.Append(CultureInfo.InvariantCulture, $" AND i.state = ${command.Parameters.Count}");
        }

        command.Parameters.AddWithValue(query.Limit);
        command.CommandText =
            $"{Select(where.ToString())} ORDER BY in_range DESC, i.last_seen DESC, i.id DESC "
            + $"LIMIT ${command.Parameters.Count}";

        var rows = await ReadRowsAsync(command, cancellationToken);
        var trends = await TrendsAsync([.. rows.Select(row => row.Issue.Id)], query.From, query.To, cancellationToken);

        return rows
            .Select(row => new IssueListItem(
                row.Issue,
                row.InRange,
                row.Users,
                trends.GetValueOrDefault(row.Issue.Id) ?? Flat(query.From, query.To),
                row.NewInRelease))
            .ToList();
    }

    /// <summary>
    /// Counts the issues that began in a window or came back in it after being resolved, and lists the busiest of both,
    /// for the weekly digest (VEY-123). Both kinds were seen in the window, so the read starts from the issues seen
    /// since its start, as the list does.
    /// </summary>
    /// <param name="from">The start of the window.</param>
    /// <param name="to">Its end.</param>
    /// <param name="limit">The most issues to list.</param>
    /// <param name="cancellationToken">Cancels the queries.</param>
    /// <returns>How many began, how many came back, and the busiest.</returns>
    public async Task<NewAndRegressedIssues> ListNewAndRegressedAsync(
        DateTimeOffset from,
        DateTimeOffset to,
        int limit,
        CancellationToken cancellationToken)
    {
        const string Began = "i.first_seen >= $1 AND i.first_seen < $2";
        const string CameBack = "i.regressed_at >= $1 AND i.regressed_at < $2";
        const string Where = $"i.last_seen >= $1 AND (({Began}) OR ({CameBack}))";

        await using var count = dataSource.CreateCommand();
        AddWindow(count, from, to);
        count.CommandText =
            $"SELECT count(*) FILTER (WHERE {Began})::int, count(*) FILTER (WHERE {CameBack})::int "
            + $"FROM alerting.issue i WHERE {Where}";

        int began;
        int cameBack;

        await using (var reader = await count.ExecuteReaderAsync(cancellationToken))
        {
            await reader.ReadAsync(cancellationToken);
            began = reader.GetInt32(0);
            cameBack = reader.GetInt32(1);
        }

        await using var list = dataSource.CreateCommand();
        AddWindow(list, from, to);
        list.Parameters.AddWithValue(limit);
        list.CommandText = $"{Select(Where)} ORDER BY in_range DESC, i.id DESC LIMIT $3";

        var rows = await ReadRowsAsync(list, cancellationToken);

        return new NewAndRegressedIssues(
            began,
            cameBack,
            rows.Select(row => new IssueListItem(row.Issue, row.InRange, row.Users, Flat(from, to), row.NewInRelease))
                .ToList());
    }

    /// <summary>Finds an issue with its figures of a window and its routes.</summary>
    /// <param name="id">The issue's ID.</param>
    /// <param name="query">The window; its filters are not used.</param>
    /// <param name="cancellationToken">Cancels the query.</param>
    /// <returns>The issue, or <see langword="null"/>.</returns>
    public async Task<IssueDetail?> FindAsync(long id, IssueQuery query, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(query);

        await using var command = dataSource.CreateCommand();
        AddWindow(command, query.From, query.To);
        command.Parameters.AddWithValue(id);
        command.CommandText = Select($"i.id = ${command.Parameters.Count}");
        var rows = await ReadRowsAsync(command, cancellationToken);

        if (rows.Count == 0)
        {
            return null;
        }

        var row = rows[0];
        var trends = await TrendsAsync([id], query.From, query.To, cancellationToken);

        await using var routes = dataSource.CreateCommand(
            """
            SELECT route, count, last_seen FROM alerting.issue_route
            WHERE issue_id = $1 ORDER BY count DESC, route LIMIT 10
            """);
        routes.Parameters.AddWithValue(id);
        await using var reader = await routes.ExecuteReaderAsync(cancellationToken);
        var list = new List<IssueRoute>();

        while (await reader.ReadAsync(cancellationToken))
        {
            list.Add(new IssueRoute(reader.GetString(0), reader.GetInt64(1), reader.GetFieldValue<DateTimeOffset>(2)));
        }

        return new IssueDetail(
            row.Issue,
            row.InRange,
            row.Users,
            trends.GetValueOrDefault(id) ?? Flat(query.From, query.To),
            list,
            row.NewInRelease);
    }

    /// <summary>
    /// Lists the open issues first seen, or come back, since a time, for the rule that alerts on them.
    /// </summary>
    /// <param name="since">The start of the window.</param>
    /// <param name="cancellationToken">Cancels the query.</param>
    /// <returns>The issues.</returns>
    public async Task<IReadOnlyList<Issue>> ListRecentAsync(DateTimeOffset since, CancellationToken cancellationToken)
    {
        await using var command = dataSource.CreateCommand(
            $"""
            SELECT {_columns} FROM alerting.issue i
            WHERE i.state = 'open' AND (i.first_seen >= $1 OR i.regressed_at >= $1)
            ORDER BY i.id
            LIMIT 500
            """);
        command.Parameters.AddWithValue(since);
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);
        var found = new List<Issue>();

        while (await reader.ReadAsync(cancellationToken))
        {
            found.Add(ReadIssue(reader));
        }

        return found;
    }

    /// <summary>Resolves, ignores, or reopens an issue, with who did it.</summary>
    /// <param name="id">The issue's ID.</param>
    /// <param name="state">The state it moves to.</param>
    /// <param name="byId">The person's ID, if known.</param>
    /// <param name="byName">The person's name, kept after their account is removed.</param>
    /// <param name="cancellationToken">Cancels the change.</param>
    /// <returns>The issue as it is now, or <see langword="null"/> when no issue has the ID.</returns>
    public async Task<Issue?> ChangeAsync(
        long id,
        IssueState state,
        Guid? byId,
        string byName,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(byName);

        // Resolving remembers the release that was the latest, so a regression can say it came back after it.
        await using var command = dataSource.CreateCommand(
            $"""
            UPDATE alerting.issue i
            SET state = $2, state_changed_at = $3, state_changed_by_id = $4, state_changed_by_name = $5,
                resolved_version = CASE WHEN $2 = 'resolved' THEN i.last_version ELSE i.resolved_version END
            WHERE i.id = $1
            RETURNING {_columns}
            """);
        command.Parameters.AddWithValue(id);
        command.Parameters.AddWithValue(StateName(state));
        command.Parameters.AddWithValue(clock.GetUtcNow());
        command.Parameters.AddWithValue(NpgsqlDbType.Uuid, (object?)byId ?? DBNull.Value);
        command.Parameters.AddWithValue(byName);
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);

        return await reader.ReadAsync(cancellationToken) ? ReadIssue(reader) : null;
    }

    /// <summary>Deletes the errors per hour older than 30 days, and the issues not seen for 90 days.</summary>
    /// <param name="now">The time now.</param>
    /// <param name="cancellationToken">Cancels the delete.</param>
    /// <returns>A task that completes once they are gone.</returns>
    public async Task DeleteOldAsync(DateTimeOffset now, CancellationToken cancellationToken)
    {
        await using var batch = dataSource.CreateBatch();
        batch.BatchCommands.Add(Command("DELETE FROM alerting.issue_hour WHERE hour < $1", now - HoursKept));
        batch.BatchCommands.Add(Command("DELETE FROM alerting.issue WHERE last_seen < $1", now - IssuesKept));
        await batch.ExecuteNonQueryAsync(cancellationToken);
    }

    private static async Task<long> UpsertIssueAsync(
        NpgsqlConnection connection,
        NpgsqlTransaction transaction,
        IssueSighting sighting,
        DateTimeOffset now,
        CancellationToken cancellationToken)
    {
        // The SET expressions read the row as it was before, so "was resolved before this error" is one condition.
        await using var command = new NpgsqlCommand(
            """
            INSERT INTO alerting.issue AS i
                (environment, fingerprint, service, type, function, message, first_seen, last_seen, first_version,
                 last_version, occurrences)
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
            ON CONFLICT (environment, fingerprint) DO UPDATE SET
                first_seen = least(i.first_seen, excluded.first_seen),
                last_seen = greatest(i.last_seen, excluded.last_seen),
                first_version = coalesce(i.first_version, excluded.first_version),
                last_version = CASE WHEN excluded.last_seen >= i.last_seen
                                    THEN coalesce(excluded.last_version, i.last_version) ELSE i.last_version END,
                occurrences = i.occurrences + excluded.occurrences,
                state = CASE WHEN i.state = 'resolved' AND excluded.last_seen > i.state_changed_at
                             THEN 'open' ELSE i.state END,
                regressed_at = CASE WHEN i.state = 'resolved' AND excluded.last_seen > i.state_changed_at
                                    THEN $12 ELSE i.regressed_at END,
                regressed_version = CASE WHEN i.state = 'resolved' AND excluded.last_seen > i.state_changed_at
                                         THEN excluded.last_version ELSE i.regressed_version END
            RETURNING i.id
            """,
            connection,
            transaction);
        command.Parameters.AddWithValue(sighting.Environment);
        command.Parameters.AddWithValue(sighting.Fingerprint);
        command.Parameters.AddWithValue(sighting.Service);
        command.Parameters.AddWithValue(sighting.Type);
        command.Parameters.AddWithValue(NpgsqlDbType.Text, (object?)sighting.Function ?? DBNull.Value);
        command.Parameters.AddWithValue(sighting.Message);
        command.Parameters.AddWithValue(sighting.FirstSeen);
        command.Parameters.AddWithValue(sighting.LastSeen);
        command.Parameters.AddWithValue(NpgsqlDbType.Text, (object?)sighting.FirstVersion ?? DBNull.Value);
        command.Parameters.AddWithValue(NpgsqlDbType.Text, (object?)sighting.LastVersion ?? DBNull.Value);
        command.Parameters.AddWithValue((long)sighting.Count);
        command.Parameters.AddWithValue(now);

        return (long)(await command.ExecuteScalarAsync(cancellationToken))!;
    }

    private static async Task AddDetailsAsync(
        NpgsqlConnection connection,
        NpgsqlTransaction transaction,
        long id,
        IssueSighting sighting,
        CancellationToken cancellationToken)
    {
        await using var batch = new NpgsqlBatch(connection, transaction);
        batch.BatchCommands.Add(Command(
            """
            INSERT INTO alerting.issue_hour (issue_id, hour, count)
            SELECT $1, hour, count FROM unnest($2::timestamptz[], $3::int[]) AS t(hour, count)
            ON CONFLICT (issue_id, hour) DO UPDATE SET count = alerting.issue_hour.count + excluded.count
            """,
            id,
            sighting.Hours.Keys.ToArray(),
            sighting.Hours.Values.ToArray()));
        batch.BatchCommands.Add(Command(
            """
            INSERT INTO alerting.issue_user (issue_id, user_id, last_seen)
            SELECT $1, user_id, last_seen FROM unnest($2::text[], $3::timestamptz[]) AS t(user_id, last_seen)
            ON CONFLICT (issue_id, user_id)
                DO UPDATE SET last_seen = greatest(alerting.issue_user.last_seen, excluded.last_seen)
            """,
            id,
            sighting.Users.Keys.ToArray(),
            sighting.Users.Values.ToArray()));
        batch.BatchCommands.Add(Command(
            """
            INSERT INTO alerting.issue_route (issue_id, route, count, last_seen)
            SELECT $1, route, count, last_seen
            FROM unnest($2::text[], $3::bigint[], $4::timestamptz[]) AS t(route, count, last_seen)
            ON CONFLICT (issue_id, route) DO UPDATE SET
                count = alerting.issue_route.count + excluded.count,
                last_seen = greatest(alerting.issue_route.last_seen, excluded.last_seen)
            """,
            id,
            sighting.Routes.Keys.ToArray(),
            sighting.Routes.Values.Select(route => (long)route.Count).ToArray(),
            sighting.Routes.Values.Select(route => route.LastSeen).ToArray()));
        await batch.ExecuteNonQueryAsync(cancellationToken);
    }

    /// <summary>
    /// The statement that reads issues with their errors and users of the window ($1 the hour the window starts in,
    /// $2 its end), and whether each first appeared in its service's latest release.
    /// </summary>
    private static string Select(string where) =>
        $"""
        SELECT {_columns}, coalesce(h.n, 0) AS in_range, coalesce(u.n, 0)::int,
               (i.first_version IS NOT NULL AND i.first_version = (
                   SELECT l.last_version FROM alerting.issue l
                   WHERE l.service = i.service AND l.environment = i.environment AND l.last_version IS NOT NULL
                   ORDER BY l.last_seen DESC LIMIT 1)) AS new_in
        FROM alerting.issue i
        LEFT JOIN LATERAL (SELECT sum(count)::bigint AS n FROM alerting.issue_hour
                           WHERE issue_id = i.id AND hour >= $1 AND hour < $2) h ON true
        LEFT JOIN LATERAL (SELECT count(*) AS n FROM alerting.issue_user
                           WHERE issue_id = i.id AND last_seen >= $1) u ON true
        WHERE {where}
        """;

    /// <summary>Adds the window as $1, the start of its first hour, and $2, its end.</summary>
    private static void AddWindow(NpgsqlCommand command, DateTimeOffset from, DateTimeOffset to)
    {
        var utc = from.UtcDateTime;
        command.Parameters.AddWithValue(new DateTimeOffset(utc.Date.AddHours(utc.Hour), TimeSpan.Zero));
        command.Parameters.AddWithValue(to);
    }

    private static async Task<List<(Issue Issue, long InRange, int Users, bool NewInRelease)>> ReadRowsAsync(
        NpgsqlCommand command,
        CancellationToken cancellationToken)
    {
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);
        var rows = new List<(Issue, long, int, bool)>();

        while (await reader.ReadAsync(cancellationToken))
        {
            rows.Add((ReadIssue(reader), reader.GetInt64(18), reader.GetInt32(19), reader.GetBoolean(20)));
        }

        return rows;
    }

    private async Task<Dictionary<long, IReadOnlyList<int>>> TrendsAsync(
        long[] ids,
        DateTimeOffset from,
        DateTimeOffset to,
        CancellationToken cancellationToken)
    {
        var trends = new Dictionary<long, IReadOnlyList<int>>();

        if (ids.Length == 0)
        {
            return trends;
        }

        await using var command = dataSource.CreateCommand();
        AddWindow(command, from, to);
        command.Parameters.AddWithValue(ids);
        command.CommandText =
            "SELECT issue_id, hour, count FROM alerting.issue_hour "
            + "WHERE issue_id = ANY($3) AND hour >= $1 AND hour < $2";
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);
        var points = Points(from, to);
        var width = (to - from) / points;

        while (await reader.ReadAsync(cancellationToken))
        {
            var id = reader.GetInt64(0);

            if (!trends.TryGetValue(id, out var trend))
            {
                trends[id] = trend = new int[points];
            }

            var at = (int)Math.Clamp((reader.GetFieldValue<DateTimeOffset>(1) - from) / width, 0, points - 1);
            ((int[])trend)[at] += reader.GetInt32(2);
        }

        return trends;
    }

    /// <summary>One point per hour of the window, at most <see cref="TrendPoints"/>.</summary>
    private static int Points(DateTimeOffset from, DateTimeOffset to) =>
        (int)Math.Clamp(Math.Ceiling((to - from).TotalHours), 1, TrendPoints);

    private static int[] Flat(DateTimeOffset from, DateTimeOffset to) => new int[Points(from, to)];

    private static Issue ReadIssue(NpgsqlDataReader reader) =>
        new(
            Id: reader.GetInt64(0),
            Environment: reader.GetString(1),
            Fingerprint: reader.GetString(2),
            Service: reader.GetString(3),
            Type: reader.GetString(4),
            Function: reader.IsDBNull(5) ? null : reader.GetString(5),
            Message: reader.GetString(6),
            FirstSeen: reader.GetFieldValue<DateTimeOffset>(7),
            LastSeen: reader.GetFieldValue<DateTimeOffset>(8),
            FirstVersion: reader.IsDBNull(9) ? null : reader.GetString(9),
            LastVersion: reader.IsDBNull(10) ? null : reader.GetString(10),
            Occurrences: reader.GetInt64(11),
            State: Enum.Parse<IssueState>(reader.GetString(12), ignoreCase: true),
            StateChangedAt: reader.IsDBNull(13) ? null : reader.GetFieldValue<DateTimeOffset>(13),
            StateChangedBy: reader.IsDBNull(14) ? null : reader.GetString(14),
            ResolvedVersion: reader.IsDBNull(15) ? null : reader.GetString(15),
            RegressedAt: reader.IsDBNull(16) ? null : reader.GetFieldValue<DateTimeOffset>(16),
            RegressedVersion: reader.IsDBNull(17) ? null : reader.GetString(17));

    private static string StateName(IssueState state) => state.ToString().ToLowerInvariant();

    /// <summary>One statement of a batch, with its parameters as $1, $2, and on.</summary>
    private static NpgsqlBatchCommand Command(string sql, params object[] values)
    {
        var command = new NpgsqlBatchCommand(sql);

        foreach (var value in values)
        {
            command.Parameters.AddWithValue(value);
        }

        return command;
    }
}
