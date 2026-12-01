using Npgsql;
using NpgsqlTypes;
using Veyra.Core.Uptime;
using Veyra.Uptime.Checks;

namespace Veyra.Uptime.Store;

/// <summary>
/// Reads and writes the checks, their results, and their outages in the <c>uptime</c> schema (ADR 0049).
/// </summary>
/// <param name="dataSource">The PostgreSQL data source.</param>
internal sealed class CheckStore(NpgsqlDataSource dataSource)
{
    private const string _columns =
        "id, environment, name, kind, target, service, expect_status, keyword, expect_address, interval_seconds, "
        + "timeout_seconds, failures_to_down, enabled, state, state_since, failures, last_run_at, last_ms, "
        + "last_detail, certificate_expires_at, created_at, created_by, updated_at, updated_by, on_map, watches_kind, "
        + "watches_name";

    private const string _uniqueViolation = "23505";

    /// <summary>Adds a check. A check switched off starts paused, any other waiting.</summary>
    /// <param name="settings">What it checks and how.</param>
    /// <param name="actor">Who adds it.</param>
    /// <param name="now">The time.</param>
    /// <param name="cancellationToken">Cancels the write.</param>
    /// <returns>The check as stored.</returns>
    /// <exception cref="CheckNameTakenException">Another check of the environment has the name.</exception>
    public async Task<CheckRow> CreateAsync(
        CheckSettings settings,
        string actor,
        DateTimeOffset now,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(settings);

        await using var command = dataSource.CreateCommand(
            $"""
            INSERT INTO uptime.uptime_check (
                id, environment, name, kind, target, service, expect_status, keyword, expect_address,
                interval_seconds, timeout_seconds, failures_to_down, enabled, on_map, watches_kind, watches_name,
                state, state_since, created_at, created_by, updated_at, updated_by)
            VALUES (
                $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $19, $20)
            RETURNING {_columns}
            """);
        command.Parameters.AddWithValue(Guid.CreateVersion7(now));
        AddSettings(command, settings);
        command.Parameters.AddWithValue((short)(settings.Enabled ? UptimeState.Waiting : UptimeState.Paused));
        command.Parameters.AddWithValue(NpgsqlDbType.TimestampTz, settings.Enabled ? DBNull.Value : (object)now);
        command.Parameters.AddWithValue(now);
        command.Parameters.AddWithValue(actor);

        try
        {
            await using var reader = await command.ExecuteReaderAsync(cancellationToken);
            await reader.ReadAsync(cancellationToken);

            return Read(reader);
        }
        catch (PostgresException exception) when (exception.SqlState == _uniqueViolation)
        {
            throw new CheckNameTakenException(
                "Another check of this environment already has this name.",
                exception);
        }
    }

    /// <summary>
    /// Changes a check. Its failures in a row start again. Switched off, it is paused and any outage ends; switched
    /// on, or checking something else, it waits for its next run.
    /// </summary>
    /// <param name="id">The check's ID.</param>
    /// <param name="settings">Its new settings.</param>
    /// <param name="actor">Who changes it.</param>
    /// <param name="now">The time.</param>
    /// <param name="cancellationToken">Cancels the write.</param>
    /// <returns>The check as stored; <see langword="null"/> when there is none with the ID.</returns>
    /// <exception cref="CheckNameTakenException">Another check of the environment has the name.</exception>
    public async Task<CheckRow?> UpdateAsync(
        Guid id,
        CheckSettings settings,
        string actor,
        DateTimeOffset now,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(settings);

        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
        await using var transaction = await connection.BeginTransactionAsync(cancellationToken);

        var current = await LockAsync(connection, transaction, id, cancellationToken);

        if (current is null)
        {
            return null;
        }

        var (state, since) = (current.State, current.Since);
        var old = current.Settings;
        var checksSomethingElse = old.Kind != settings.Kind
            || old.Target != settings.Target
            || !string.Equals(old.Service, settings.Service, StringComparison.OrdinalIgnoreCase);

        if (!settings.Enabled)
        {
            (state, since) = current.State == UptimeState.Paused ? (state, since) : (UptimeState.Paused, now);
        }
        else if (current.State == UptimeState.Paused || checksSomethingElse)
        {
            (state, since) = (UptimeState.Waiting, null);
        }

        if (current.State == UptimeState.Down && state != UptimeState.Down)
        {
            await EndOutageAsync(connection, transaction, id, now, cancellationToken);
        }

        await using var command = new NpgsqlCommand(
            $"""
            UPDATE uptime.uptime_check SET
                environment = $2, name = $3, kind = $4, target = $5, service = $6, expect_status = $7,
                keyword = $8, expect_address = $9, interval_seconds = $10, timeout_seconds = $11,
                failures_to_down = $12, enabled = $13, on_map = $14, watches_kind = $15, watches_name = $16,
                state = $17, state_since = $18, failures = 0,
                updated_at = $19, updated_by = $20
            WHERE id = $1
            RETURNING {_columns}
            """,
            connection,
            transaction);
        command.Parameters.AddWithValue(id);
        AddSettings(command, settings);
        command.Parameters.AddWithValue((short)state);
        command.Parameters.AddWithValue(NpgsqlDbType.TimestampTz, (object?)since ?? DBNull.Value);
        command.Parameters.AddWithValue(now);
        command.Parameters.AddWithValue(actor);

        CheckRow updated;

        try
        {
            await using var reader = await command.ExecuteReaderAsync(cancellationToken);
            await reader.ReadAsync(cancellationToken);
            updated = Read(reader);
        }
        catch (PostgresException exception) when (exception.SqlState == _uniqueViolation)
        {
            throw new CheckNameTakenException(
                "Another check of this environment already has this name.",
                exception);
        }

        await transaction.CommitAsync(cancellationToken);

        return updated;
    }

    /// <summary>Deletes a check with its results and outages.</summary>
    /// <param name="id">The check's ID.</param>
    /// <param name="cancellationToken">Cancels the write.</param>
    /// <returns>The check as it was; <see langword="null"/> when there is none with the ID.</returns>
    public async Task<CheckRow?> DeleteAsync(Guid id, CancellationToken cancellationToken)
    {
        await using var command = dataSource.CreateCommand(
            $"DELETE FROM uptime.uptime_check WHERE id = $1 RETURNING {_columns}");
        command.Parameters.AddWithValue(id);

        return await ReadOneAsync(command, cancellationToken);
    }

    /// <summary>Reads one check.</summary>
    /// <param name="id">The check's ID.</param>
    /// <param name="cancellationToken">Cancels the read.</param>
    /// <returns>The check; <see langword="null"/> when there is none with the ID.</returns>
    public async Task<CheckRow?> GetAsync(Guid id, CancellationToken cancellationToken)
    {
        await using var command = dataSource.CreateCommand(
            $"SELECT {_columns} FROM uptime.uptime_check WHERE id = $1");
        command.Parameters.AddWithValue(id);

        return await ReadOneAsync(command, cancellationToken);
    }

    /// <summary>Lists checks: down first, then waiting, up, and paused, each by name.</summary>
    /// <param name="query">Which checks.</param>
    /// <param name="cancellationToken">Cancels the read.</param>
    /// <returns>The checks.</returns>
    public async Task<IReadOnlyList<CheckRow>> ListAsync(CheckListQuery query, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(query);

        await using var command = dataSource.CreateCommand(
            $"""
            SELECT {_columns}
            FROM uptime.uptime_check
            WHERE ($1::text[] IS NULL OR environment = ANY($1))
              AND ($2::smallint IS NULL OR state = $2)
              AND ($3::text IS NULL OR strpos(lower(name), lower($3)) > 0 OR strpos(lower(target), lower($3)) > 0)
              AND ($4::text IS NULL OR (watches_kind = $4 AND lower(watches_name) = lower($5)))
            ORDER BY CASE state WHEN 2 THEN 0 WHEN 0 THEN 1 WHEN 1 THEN 2 ELSE 3 END, lower(name), environment
            """);
        command.Parameters.AddWithValue(
            NpgsqlDbType.Array | NpgsqlDbType.Text,
            (object?)query.Environments?.ToArray() ?? DBNull.Value);
        command.Parameters.AddWithValue(
            NpgsqlDbType.Smallint,
            query.State is { } state ? (object)(short)state : DBNull.Value);
        command.Parameters.AddWithValue(
            NpgsqlDbType.Text,
            string.IsNullOrWhiteSpace(query.Search) ? DBNull.Value : (object)query.Search.Trim());
        command.Parameters.AddWithValue(NpgsqlDbType.Text, (object?)query.Watches?.Kind ?? DBNull.Value);
        command.Parameters.AddWithValue(NpgsqlDbType.Text, (object?)query.Watches?.Name ?? DBNull.Value);

        return await ReadAllAsync(command, cancellationToken);
    }

    /// <summary>Lists the network checks that are due: switched on, and never run or run an interval ago.</summary>
    /// <param name="now">The time.</param>
    /// <param name="limit">The most checks to return, the longest waiting first.</param>
    /// <param name="cancellationToken">Cancels the read.</param>
    /// <returns>The checks.</returns>
    public async Task<IReadOnlyList<CheckRow>> ListDueAsync(
        DateTimeOffset now,
        int limit,
        CancellationToken cancellationToken)
    {
        await using var command = dataSource.CreateCommand(
            $"""
            SELECT {_columns}
            FROM uptime.uptime_check
            WHERE enabled AND kind <> 'windows-service'
              AND (last_run_at IS NULL OR last_run_at + make_interval(secs => interval_seconds) <= $1)
            ORDER BY last_run_at NULLS FIRST
            LIMIT $2
            """);
        command.Parameters.AddWithValue(now);
        command.Parameters.AddWithValue(limit);

        return await ReadAllAsync(command, cancellationToken);
    }

    /// <summary>Lists the Windows service checks of a host that are switched on.</summary>
    /// <param name="host">The host, in any case.</param>
    /// <param name="cancellationToken">Cancels the read.</param>
    /// <returns>The checks.</returns>
    public async Task<IReadOnlyList<CheckRow>> ListServiceChecksAsync(string host, CancellationToken cancellationToken)
    {
        await using var command = dataSource.CreateCommand(
            $"""
            SELECT {_columns}
            FROM uptime.uptime_check
            WHERE kind = 'windows-service' AND lower(target) = lower($1) AND enabled
            """);
        command.Parameters.AddWithValue(host);

        return await ReadAllAsync(command, cancellationToken);
    }

    /// <summary>Lists the hosts with a Windows service check switched on.</summary>
    /// <param name="cancellationToken">Cancels the read.</param>
    /// <returns>The hosts, in lower case, each once.</returns>
    public async Task<IReadOnlyList<string>> ListWatchedHostsAsync(CancellationToken cancellationToken)
    {
        await using var command = dataSource.CreateCommand(
            """
            SELECT DISTINCT lower(target)
            FROM uptime.uptime_check
            WHERE kind = 'windows-service' AND enabled
            ORDER BY 1
            """);

        var hosts = new List<string>();
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);

        while (await reader.ReadAsync(cancellationToken))
        {
            hosts.Add(reader.GetString(0));
        }

        return hosts;
    }

    /// <summary>
    /// Stores one run, or one event of a Windows service, and moves the check on. An event seen before is not stored
    /// again; one older than the check's last keeps its place in the history but does not change the state.
    /// </summary>
    /// <param name="id">The check's ID.</param>
    /// <param name="outcome">What the run found.</param>
    /// <param name="cancellationToken">Cancels the write.</param>
    /// <returns>
    /// What the run changed; <see langword="null"/> when it changed nothing: seen before, older than the last, the
    /// check switched off, or gone.
    /// </returns>
    public async Task<CheckStep?> RecordAsync(Guid id, RunOutcome outcome, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(outcome);

        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
        await using var transaction = await connection.BeginTransactionAsync(cancellationToken);

        var current = await LockAsync(connection, transaction, id, cancellationToken);

        if (current is null)
        {
            return null;
        }

        await using (var insert = new NpgsqlCommand(
            """
            INSERT INTO uptime.check_result (check_id, at, ok, ms, detail)
            VALUES ($1, $2, $3, $4, $5)
            ON CONFLICT DO NOTHING
            """,
            connection,
            transaction))
        {
            insert.Parameters.AddWithValue(id);
            insert.Parameters.AddWithValue(outcome.At);
            insert.Parameters.AddWithValue(outcome.Ok);
            insert.Parameters.AddWithValue(NpgsqlDbType.Integer, (object?)outcome.Ms ?? DBNull.Value);
            insert.Parameters.AddWithValue(NpgsqlDbType.Text, (object?)outcome.Detail ?? DBNull.Value);

            if (await insert.ExecuteNonQueryAsync(cancellationToken) == 0)
            {
                return null;
            }
        }

        if (!current.Settings.Enabled || (current.LastRunAt is { } last && outcome.At <= last))
        {
            await transaction.CommitAsync(cancellationToken);

            return null;
        }

        var step = CheckProgress.Apply(current.Standing, outcome, current.Settings.FailuresToDown);

        await using (var update = new NpgsqlCommand(
            """
            UPDATE uptime.uptime_check SET
                state = $2, state_since = $3, failures = $4, last_run_at = $5, last_ms = $6, last_detail = $7,
                certificate_expires_at = coalesce($8, certificate_expires_at)
            WHERE id = $1
            """,
            connection,
            transaction))
        {
            update.Parameters.AddWithValue(id);
            update.Parameters.AddWithValue((short)step.Standing.State);
            update.Parameters.AddWithValue(NpgsqlDbType.TimestampTz, (object?)step.Standing.Since ?? DBNull.Value);
            update.Parameters.AddWithValue(step.Standing.Failures);
            update.Parameters.AddWithValue(outcome.At);
            update.Parameters.AddWithValue(NpgsqlDbType.Integer, (object?)outcome.Ms ?? DBNull.Value);
            update.Parameters.AddWithValue(NpgsqlDbType.Text, (object?)outcome.Detail ?? DBNull.Value);
            update.Parameters.AddWithValue(
                NpgsqlDbType.TimestampTz,
                (object?)outcome.CertificateExpiresAt ?? DBNull.Value);
            await update.ExecuteNonQueryAsync(cancellationToken);
        }

        if (step.OutageStarts)
        {
            await using var start = new NpgsqlCommand(
                """
                INSERT INTO uptime.check_outage (check_id, started_at, detail)
                VALUES ($1, $2, $3)
                ON CONFLICT DO NOTHING
                """,
                connection,
                transaction);
            start.Parameters.AddWithValue(id);
            start.Parameters.AddWithValue(outcome.At);
            start.Parameters.AddWithValue(NpgsqlDbType.Text, (object?)outcome.Detail ?? DBNull.Value);
            await start.ExecuteNonQueryAsync(cancellationToken);
        }

        if (step.OutageEnds)
        {
            await EndOutageAsync(connection, transaction, id, outcome.At, cancellationToken);
        }

        await transaction.CommitAsync(cancellationToken);

        return step;
    }

    /// <summary>
    /// Reads uptime over a range: the share of it without an outage, counted from when each check was added.
    /// </summary>
    /// <param name="ids">The checks.</param>
    /// <param name="from">The start of the range.</param>
    /// <param name="to">The end of the range.</param>
    /// <param name="cancellationToken">Cancels the read.</param>
    /// <returns>Per check, its uptime from 0 to 1; <see langword="null"/> for one added after the range.</returns>
    public async Task<IReadOnlyDictionary<Guid, double?>> UptimeAsync(
        IReadOnlyCollection<Guid> ids,
        DateTimeOffset from,
        DateTimeOffset to,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(ids);

        var uptime = new Dictionary<Guid, double?>();

        if (ids.Count == 0)
        {
            return uptime;
        }

        await using var command = dataSource.CreateCommand(
            """
            SELECT c.id,
                   greatest($2, c.created_at) AS counted_from,
                   coalesce(sum(extract(epoch FROM
                       least(coalesce(o.ended_at, $3), $3) - greatest(o.started_at, $2, c.created_at))), 0)
            FROM uptime.uptime_check c
            LEFT JOIN uptime.check_outage o
              ON o.check_id = c.id
             AND o.started_at < $3
             AND (o.ended_at IS NULL OR o.ended_at > greatest($2, c.created_at))
            WHERE c.id = ANY($1)
            GROUP BY c.id, c.created_at
            """);
        command.Parameters.AddWithValue(ids.ToArray());
        command.Parameters.AddWithValue(from);
        command.Parameters.AddWithValue(to);

        await using var reader = await command.ExecuteReaderAsync(cancellationToken);

        while (await reader.ReadAsync(cancellationToken))
        {
            var countedFrom = reader.GetFieldValue<DateTimeOffset>(1);
            var seconds = (to - countedFrom).TotalSeconds;
            var down = Convert.ToDouble(reader.GetValue(2), System.Globalization.CultureInfo.InvariantCulture);

            uptime[reader.GetGuid(0)] = seconds <= 0 ? null : Math.Clamp(1 - (down / seconds), 0, 1);
        }

        return uptime;
    }

    /// <summary>Reads a check's response time over a range, in steps.</summary>
    /// <param name="id">The check's ID.</param>
    /// <param name="from">The start of the range.</param>
    /// <param name="to">The end of the range.</param>
    /// <param name="step">The length of one step.</param>
    /// <param name="cancellationToken">Cancels the read.</param>
    /// <returns>The steps that hold runs, oldest first.</returns>
    public async Task<IReadOnlyList<ResponseBucket>> ResponseTimesAsync(
        Guid id,
        DateTimeOffset from,
        DateTimeOffset to,
        TimeSpan step,
        CancellationToken cancellationToken)
    {
        await using var command = dataSource.CreateCommand(
            """
            SELECT date_bin($4, at, $2) AS bucket,
                   avg(ms) FILTER (WHERE ok AND ms IS NOT NULL),
                   count(*),
                   count(*) FILTER (WHERE NOT ok)
            FROM uptime.check_result
            WHERE check_id = $1 AND at >= $2 AND at < $3
            GROUP BY bucket
            ORDER BY bucket
            """);
        command.Parameters.AddWithValue(id);
        command.Parameters.AddWithValue(from);
        command.Parameters.AddWithValue(to);
        command.Parameters.AddWithValue(step);

        var buckets = new List<ResponseBucket>();
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);

        while (await reader.ReadAsync(cancellationToken))
        {
            buckets.Add(new ResponseBucket(
                reader.GetFieldValue<DateTimeOffset>(0),
                reader.IsDBNull(1)
                    ? null
                    : Convert.ToDouble(reader.GetValue(1), System.Globalization.CultureInfo.InvariantCulture),
                (int)reader.GetInt64(2),
                (int)reader.GetInt64(3)));
        }

        return buckets;
    }

    /// <summary>Lists a check's outages that overlap a range, the newest first.</summary>
    /// <param name="id">The check's ID.</param>
    /// <param name="from">The start of the range.</param>
    /// <param name="to">The end of the range.</param>
    /// <param name="limit">The most outages to return.</param>
    /// <param name="cancellationToken">Cancels the read.</param>
    /// <returns>The outages.</returns>
    public async Task<IReadOnlyList<OutageRow>> ListOutagesAsync(
        Guid id,
        DateTimeOffset from,
        DateTimeOffset to,
        int limit,
        CancellationToken cancellationToken)
    {
        await using var command = dataSource.CreateCommand(
            """
            SELECT started_at, ended_at, detail
            FROM uptime.check_outage
            WHERE check_id = $1 AND started_at < $3 AND (ended_at IS NULL OR ended_at > $2)
            ORDER BY started_at DESC
            LIMIT $4
            """);
        command.Parameters.AddWithValue(id);
        command.Parameters.AddWithValue(from);
        command.Parameters.AddWithValue(to);
        command.Parameters.AddWithValue(limit);

        var outages = new List<OutageRow>();
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);

        while (await reader.ReadAsync(cancellationToken))
        {
            outages.Add(new OutageRow(
                reader.GetFieldValue<DateTimeOffset>(0),
                reader.IsDBNull(1) ? null : reader.GetFieldValue<DateTimeOffset>(1),
                reader.IsDBNull(2) ? null : reader.GetString(2)));
        }

        return outages;
    }

    /// <summary>Lists a check's results, the newest first, a page at a time.</summary>
    /// <param name="id">The check's ID.</param>
    /// <param name="before">
    /// Only results before this time, for the next page; <see langword="null"/> for the first.
    /// </param>
    /// <param name="limit">The most results to return.</param>
    /// <param name="cancellationToken">Cancels the read.</param>
    /// <returns>The results.</returns>
    public async Task<IReadOnlyList<ResultRow>> ListResultsAsync(
        Guid id,
        DateTimeOffset? before,
        int limit,
        CancellationToken cancellationToken)
    {
        await using var command = dataSource.CreateCommand(
            """
            SELECT at, ok, ms, detail
            FROM uptime.check_result
            WHERE check_id = $1 AND ($2::timestamptz IS NULL OR at < $2)
            ORDER BY at DESC
            LIMIT $3
            """);
        command.Parameters.AddWithValue(id);
        command.Parameters.AddWithValue(NpgsqlDbType.TimestampTz, (object?)before ?? DBNull.Value);
        command.Parameters.AddWithValue(limit);

        var results = new List<ResultRow>();
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);

        while (await reader.ReadAsync(cancellationToken))
        {
            results.Add(new ResultRow(
                reader.GetFieldValue<DateTimeOffset>(0),
                reader.GetBoolean(1),
                reader.IsDBNull(2) ? null : reader.GetInt32(2),
                reader.IsDBNull(3) ? null : reader.GetString(3)));
        }

        return results;
    }

    /// <summary>Deletes results and ended outages older than their limits.</summary>
    /// <param name="resultsBefore">Results before this time go.</param>
    /// <param name="outagesBefore">Outages that ended before this time go.</param>
    /// <param name="cancellationToken">Cancels the write.</param>
    /// <returns>A task that completes when they are deleted.</returns>
    public async Task CleanUpAsync(
        DateTimeOffset resultsBefore,
        DateTimeOffset outagesBefore,
        CancellationToken cancellationToken)
    {
        await using var batch = dataSource.CreateBatch();

        var results = new NpgsqlBatchCommand("DELETE FROM uptime.check_result WHERE at < $1");
        results.Parameters.Add(new NpgsqlParameter { Value = resultsBefore });
        batch.BatchCommands.Add(results);

        var outages = new NpgsqlBatchCommand("DELETE FROM uptime.check_outage WHERE ended_at < $1");
        outages.Parameters.Add(new NpgsqlParameter { Value = outagesBefore });
        batch.BatchCommands.Add(outages);

        await batch.ExecuteNonQueryAsync(cancellationToken);
    }

    private static void AddSettings(NpgsqlCommand command, CheckSettings settings)
    {
        command.Parameters.AddWithValue(settings.Environment);
        command.Parameters.AddWithValue(settings.Name);
        command.Parameters.AddWithValue(settings.Kind);
        command.Parameters.AddWithValue(settings.Target);
        command.Parameters.AddWithValue(NpgsqlDbType.Text, (object?)settings.Service ?? DBNull.Value);
        command.Parameters.AddWithValue(NpgsqlDbType.Text, (object?)settings.ExpectStatus ?? DBNull.Value);
        command.Parameters.AddWithValue(NpgsqlDbType.Text, (object?)settings.Keyword ?? DBNull.Value);
        command.Parameters.AddWithValue(NpgsqlDbType.Text, (object?)settings.ExpectAddress ?? DBNull.Value);
        command.Parameters.AddWithValue(settings.IntervalSeconds);
        command.Parameters.AddWithValue(settings.TimeoutSeconds);
        command.Parameters.AddWithValue(settings.FailuresToDown);
        command.Parameters.AddWithValue(settings.Enabled);
        command.Parameters.AddWithValue(settings.OnMap);
        command.Parameters.AddWithValue(NpgsqlDbType.Text, (object?)settings.Watches?.Kind ?? DBNull.Value);
        command.Parameters.AddWithValue(NpgsqlDbType.Text, (object?)settings.Watches?.Name ?? DBNull.Value);
    }

    private static async Task<CheckRow?> LockAsync(
        NpgsqlConnection connection,
        NpgsqlTransaction transaction,
        Guid id,
        CancellationToken cancellationToken)
    {
        await using var command = new NpgsqlCommand(
            $"SELECT {_columns} FROM uptime.uptime_check WHERE id = $1 FOR UPDATE",
            connection,
            transaction);
        command.Parameters.AddWithValue(id);

        return await ReadOneAsync(command, cancellationToken);
    }

    private static async Task EndOutageAsync(
        NpgsqlConnection connection,
        NpgsqlTransaction transaction,
        Guid id,
        DateTimeOffset at,
        CancellationToken cancellationToken)
    {
        await using var command = new NpgsqlCommand(
            "UPDATE uptime.check_outage SET ended_at = $2 WHERE check_id = $1 AND ended_at IS NULL",
            connection,
            transaction);
        command.Parameters.AddWithValue(id);
        command.Parameters.AddWithValue(at);
        await command.ExecuteNonQueryAsync(cancellationToken);
    }

    private static async Task<CheckRow?> ReadOneAsync(NpgsqlCommand command, CancellationToken cancellationToken)
    {
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);

        return await reader.ReadAsync(cancellationToken) ? Read(reader) : null;
    }

    private static async Task<IReadOnlyList<CheckRow>> ReadAllAsync(
        NpgsqlCommand command,
        CancellationToken cancellationToken)
    {
        var rows = new List<CheckRow>();
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);

        while (await reader.ReadAsync(cancellationToken))
        {
            rows.Add(Read(reader));
        }

        return rows;
    }

    private static CheckRow Read(NpgsqlDataReader reader)
    {
        var settings = new CheckSettings(
            reader.GetString(1),
            reader.GetString(2),
            reader.GetString(3),
            reader.GetString(4),
            Text(reader, 5),
            Text(reader, 6),
            Text(reader, 7),
            Text(reader, 8),
            reader.GetInt32(9),
            reader.GetInt32(10),
            reader.GetInt32(11),
            reader.GetBoolean(12),
            reader.GetBoolean(24),
            Text(reader, 25) is { } watchesKind ? new CheckWatches(watchesKind, reader.GetString(26)) : null);

        return new CheckRow(
            reader.GetGuid(0),
            settings,
            (UptimeState)reader.GetInt16(13),
            Time(reader, 14),
            reader.GetInt32(15),
            Time(reader, 16),
            reader.IsDBNull(17) ? null : reader.GetInt32(17),
            Text(reader, 18),
            Time(reader, 19),
            reader.GetFieldValue<DateTimeOffset>(20),
            reader.GetString(21),
            reader.GetFieldValue<DateTimeOffset>(22),
            reader.GetString(23));
    }

    private static string? Text(NpgsqlDataReader reader, int ordinal) =>
        reader.IsDBNull(ordinal) ? null : reader.GetString(ordinal);

    private static DateTimeOffset? Time(NpgsqlDataReader reader, int ordinal) =>
        reader.IsDBNull(ordinal) ? null : reader.GetFieldValue<DateTimeOffset>(ordinal);
}
