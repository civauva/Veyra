using Npgsql;
using NpgsqlTypes;
using Veyra.Core.Security;

namespace Veyra.Access.Keys;

/// <summary>
/// Reads and writes browser apps in <c>access.browser_app</c> (ADR 0038).
/// </summary>
/// <param name="dataSource">The PostgreSQL connection pool.</param>
internal sealed class BrowserAppStore(NpgsqlDataSource dataSource)
{
    private const string _columns =
        "id, name, service, environment, origins, visitor_records_per_minute, app_records_per_minute, display_prefix, "
        + "created_at, key_replaced_at, last_used_at, trace_rate_percent, allow_local_development";

    // PostgreSQL's unique_violation, raised for a second app with the same service and environment.
    private const string _uniqueViolation = "23505";

    /// <summary>Stores a new app with the hash of its send key.</summary>
    /// <param name="app">The app to store.</param>
    /// <param name="hash">The SHA-256 hash of the send key.</param>
    /// <param name="createdBy">The Admin who adds it.</param>
    /// <param name="cancellationToken">Cancels the insert.</param>
    /// <returns><see langword="false"/> when an app already has the same service and environment.</returns>
    public async Task<bool> InsertAsync(
        BrowserApp app,
        byte[] hash,
        Guid createdBy,
        CancellationToken cancellationToken)
    {
        await using var command = dataSource.CreateCommand(
            """
            INSERT INTO access.browser_app
                (id, name, service, environment, origins, visitor_records_per_minute, app_records_per_minute,
                 display_prefix, key_hash, created_by, created_at, trace_rate_percent, allow_local_development)
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
            """);

        command.Parameters.AddWithValue(app.Id);
        command.Parameters.AddWithValue(app.Name);
        command.Parameters.AddWithValue(app.Service);
        command.Parameters.AddWithValue(app.Environment);
        command.Parameters.AddWithValue(NpgsqlDbType.Array | NpgsqlDbType.Text, app.Origins.ToArray());
        command.Parameters.AddWithValue(app.VisitorRecordsPerMinute);
        command.Parameters.AddWithValue(app.AppRecordsPerMinute);
        command.Parameters.AddWithValue(app.DisplayPrefix);
        command.Parameters.AddWithValue(hash);
        command.Parameters.AddWithValue(createdBy);
        command.Parameters.AddWithValue(app.CreatedAt);
        command.Parameters.AddWithValue(NpgsqlDbType.Double, (object?)app.TraceRatePercent ?? DBNull.Value);
        command.Parameters.AddWithValue(app.AllowLocalDevelopment);

        try
        {
            await command.ExecuteNonQueryAsync(cancellationToken);

            return true;
        }
        catch (PostgresException exception) when (exception.SqlState == _uniqueViolation)
        {
            return false;
        }
    }

    /// <summary>Changes what an app is and where and how much it may send. Its key stays.</summary>
    /// <param name="id">The app's ID.</param>
    /// <param name="input">The normalized input.</param>
    /// <param name="cancellationToken">Cancels the update.</param>
    /// <returns>
    /// The changed app; <see langword="null"/> when there is no such app. Throws
    /// <see cref="AccessConflictException"/> when another app has the same service and environment.
    /// </returns>
    public async Task<BrowserApp?> UpdateAsync(Guid id, BrowserAppInput input, CancellationToken cancellationToken)
    {
        await using var command = dataSource.CreateCommand(
            $"""
            UPDATE access.browser_app
            SET name = $2, service = $3, environment = $4, origins = $5, visitor_records_per_minute = $6,
                app_records_per_minute = $7, trace_rate_percent = $8,
                allow_local_development = $9
            WHERE id = $1
            RETURNING {_columns}
            """);

        command.Parameters.AddWithValue(id);
        command.Parameters.AddWithValue(input.Name);
        command.Parameters.AddWithValue(input.Service);
        command.Parameters.AddWithValue(input.Environment);
        command.Parameters.AddWithValue(NpgsqlDbType.Array | NpgsqlDbType.Text, input.Origins.ToArray());
        command.Parameters.AddWithValue(input.VisitorRecordsPerMinute);
        command.Parameters.AddWithValue(input.AppRecordsPerMinute);
        command.Parameters.AddWithValue(NpgsqlDbType.Double, (object?)input.TraceRatePercent ?? DBNull.Value);
        command.Parameters.AddWithValue(input.AllowLocalDevelopment);

        try
        {
            var apps = await ReadAllAsync(command, cancellationToken);

            return apps.Count == 0 ? null : apps[0];
        }
        catch (PostgresException exception) when (exception.SqlState == _uniqueViolation)
        {
            throw new AccessConflictException(
                $"A browser app for {input.Service} in {input.Environment} exists already.");
        }
    }

    /// <summary>Gives an app a new send key; the old one stops matching at once.</summary>
    /// <param name="id">The app's ID.</param>
    /// <param name="displayPrefix">The start of the new key.</param>
    /// <param name="hash">The SHA-256 hash of the new key.</param>
    /// <param name="replacedAt">When the key was replaced.</param>
    /// <param name="cancellationToken">Cancels the update.</param>
    /// <returns>The app; <see langword="null"/> when there is no such app.</returns>
    public async Task<BrowserApp?> ReplaceKeyAsync(
        Guid id,
        string displayPrefix,
        byte[] hash,
        DateTimeOffset replacedAt,
        CancellationToken cancellationToken)
    {
        await using var command = dataSource.CreateCommand(
            $"""
            UPDATE access.browser_app
            SET display_prefix = $2, key_hash = $3, key_replaced_at = $4, last_used_at = NULL
            WHERE id = $1
            RETURNING {_columns}
            """);

        command.Parameters.AddWithValue(id);
        command.Parameters.AddWithValue(displayPrefix);
        command.Parameters.AddWithValue(hash);
        command.Parameters.AddWithValue(replacedAt);

        var apps = await ReadAllAsync(command, cancellationToken);

        return apps.Count == 0 ? null : apps[0];
    }

    /// <summary>Removes an app, and with it its key.</summary>
    /// <param name="id">The app's ID.</param>
    /// <param name="cancellationToken">Cancels the delete.</param>
    /// <returns>The removed app; <see langword="null"/> when there is no such app.</returns>
    public async Task<BrowserApp?> DeleteAsync(Guid id, CancellationToken cancellationToken)
    {
        await using var command = dataSource.CreateCommand(
            $"DELETE FROM access.browser_app WHERE id = $1 RETURNING {_columns}");
        command.Parameters.AddWithValue(id);

        var apps = await ReadAllAsync(command, cancellationToken);

        return apps.Count == 0 ? null : apps[0];
    }

    /// <summary>Lists every app by service, then environment.</summary>
    /// <param name="cancellationToken">Cancels the query.</param>
    /// <returns>The apps.</returns>
    public async Task<IReadOnlyList<BrowserApp>> ListAsync(CancellationToken cancellationToken)
    {
        await using var command = dataSource.CreateCommand(
            $"SELECT {_columns} FROM access.browser_app ORDER BY service, environment");

        return await ReadAllAsync(command, cancellationToken);
    }

    /// <summary>Finds the app whose send key has the given hash.</summary>
    /// <param name="hash">The SHA-256 hash of a presented key.</param>
    /// <param name="cancellationToken">Cancels the query.</param>
    /// <returns>The app, or <see langword="null"/> when no app has that key.</returns>
    public async Task<BrowserApp?> FindByHashAsync(byte[] hash, CancellationToken cancellationToken)
    {
        await using var command = dataSource.CreateCommand(
            $"SELECT {_columns} FROM access.browser_app WHERE key_hash = $1");
        command.Parameters.AddWithValue(hash);

        var apps = await ReadAllAsync(command, cancellationToken);

        return apps.Count == 0 ? null : apps[0];
    }

    /// <summary>Lists the sites of every app, for answering CORS preflights.</summary>
    /// <param name="cancellationToken">Cancels the query.</param>
    /// <returns>Every listed origin, once.</returns>
    public async Task<IReadOnlyList<string>> ListOriginsAsync(CancellationToken cancellationToken)
    {
        await using var command = dataSource.CreateCommand(
            "SELECT DISTINCT unnest(origins || CASE WHEN allow_local_development THEN ARRAY[$1] ELSE '{}'::text[] END) "
            + "FROM access.browser_app");
        command.Parameters.AddWithValue(BrowserAppCheck.LocalDevelopment);
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);

        var origins = new List<string>();

        while (await reader.ReadAsync(cancellationToken))
        {
            origins.Add(reader.GetString(0));
        }

        return origins;
    }

    /// <summary>Records when an app's key was last presented.</summary>
    /// <param name="id">The app's ID.</param>
    /// <param name="usedAt">The time of use.</param>
    /// <param name="cancellationToken">Cancels the update.</param>
    /// <returns>A task that completes when the time is recorded.</returns>
    public async Task TouchAsync(Guid id, DateTimeOffset usedAt, CancellationToken cancellationToken)
    {
        await using var command = dataSource.CreateCommand(
            "UPDATE access.browser_app SET last_used_at = $2 WHERE id = $1");
        command.Parameters.AddWithValue(id);
        command.Parameters.AddWithValue(usedAt);

        await command.ExecuteNonQueryAsync(cancellationToken);
    }

    private static async Task<IReadOnlyList<BrowserApp>> ReadAllAsync(
        NpgsqlCommand command,
        CancellationToken cancellationToken)
    {
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);

        var apps = new List<BrowserApp>();

        while (await reader.ReadAsync(cancellationToken))
        {
            apps.Add(new BrowserApp(
                Id: reader.GetGuid(0),
                Name: reader.GetString(1),
                Service: reader.GetString(2),
                Environment: reader.GetString(3),
                Origins: reader.GetFieldValue<string[]>(4),
                VisitorRecordsPerMinute: reader.GetInt32(5),
                AppRecordsPerMinute: reader.GetInt32(6),
                DisplayPrefix: reader.GetString(7),
                CreatedAt: reader.GetFieldValue<DateTimeOffset>(8),
                KeyReplacedAt: reader.IsDBNull(9) ? null : reader.GetFieldValue<DateTimeOffset>(9),
                LastUsedAt: reader.IsDBNull(10) ? null : reader.GetFieldValue<DateTimeOffset>(10),
                TraceRatePercent: reader.IsDBNull(11) ? null : reader.GetDouble(11),
                AllowLocalDevelopment: reader.GetBoolean(12)));
        }

        return apps;
    }
}
