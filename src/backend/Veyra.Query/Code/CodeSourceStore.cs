using Npgsql;

namespace Veyra.Query.Code;

/// <summary>Reads and writes code sources in <c>query.code_source</c> (ADR 0034).</summary>
/// <param name="dataSource">The PostgreSQL connection pool.</param>
internal sealed class CodeSourceStore(NpgsqlDataSource dataSource)
{
    private const string _columns =
        "id, service_name, provider, server_url, repository, branch, trace_prefix, repository_folder, "
        + "token_protected, created_at, updated_at";

    /// <summary>Lists every code source, by service.</summary>
    /// <param name="cancellationToken">Cancels the query.</param>
    /// <returns>The code sources.</returns>
    public async Task<IReadOnlyList<CodeSource>> ListAsync(CancellationToken cancellationToken)
    {
        await using var command = dataSource.CreateCommand(
            $"SELECT {_columns} FROM query.code_source ORDER BY lower(service_name)");
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);

        var sources = new List<CodeSource>();

        while (await reader.ReadAsync(cancellationToken))
        {
            sources.Add(Read(reader));
        }

        return sources;
    }

    /// <summary>Finds a code source by its ID.</summary>
    /// <param name="id">The ID.</param>
    /// <param name="cancellationToken">Cancels the query.</param>
    /// <returns>The code source, or <see langword="null"/>.</returns>
    public Task<CodeSource?> FindAsync(Guid id, CancellationToken cancellationToken) =>
        FindOneAsync("id = $1", id, cancellationToken);

    /// <summary>Finds the code source of a service, ignoring case.</summary>
    /// <param name="service">The service's name.</param>
    /// <param name="cancellationToken">Cancels the query.</param>
    /// <returns>The code source, or <see langword="null"/>.</returns>
    public Task<CodeSource?> FindByServiceAsync(string service, CancellationToken cancellationToken) =>
        FindOneAsync("lower(service_name) = lower($1)", service, cancellationToken);

    /// <summary>Stores a new code source.</summary>
    /// <param name="source">The code source.</param>
    /// <param name="cancellationToken">Cancels the insert.</param>
    /// <returns><see langword="false"/> when another code source already explains the service.</returns>
    public async Task<bool> InsertAsync(CodeSource source, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(source);

        await using var command = dataSource.CreateCommand(
            $"""
            INSERT INTO query.code_source ({_columns})
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
            ON CONFLICT DO NOTHING
            """);
        AddValues(command, source);

        return await command.ExecuteNonQueryAsync(cancellationToken) == 1;
    }

    /// <summary>Replaces a code source.</summary>
    /// <param name="source">The code source as it should be.</param>
    /// <param name="cancellationToken">Cancels the update.</param>
    /// <returns><see langword="false"/> when no code source has the ID.</returns>
    /// <exception cref="CodeConflictException">Another code source already explains the service.</exception>
    public async Task<bool> UpdateAsync(CodeSource source, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(source);

        await using var command = dataSource.CreateCommand(
            """
            UPDATE query.code_source
            SET service_name = $2, provider = $3, server_url = $4, repository = $5, branch = $6, trace_prefix = $7,
                repository_folder = $8, token_protected = $9, updated_at = $11
            WHERE id = $1
            """);
        AddValues(command, source);

        try
        {
            return await command.ExecuteNonQueryAsync(cancellationToken) == 1;
        }
        catch (PostgresException error) when (error.SqlState == PostgresErrorCodes.UniqueViolation)
        {
            throw new CodeConflictException($"Another code source already explains {source.Service}.", error);
        }
    }

    /// <summary>Removes a code source.</summary>
    /// <param name="id">The ID.</param>
    /// <param name="cancellationToken">Cancels the delete.</param>
    /// <returns><see langword="false"/> when no code source has the ID.</returns>
    public async Task<bool> DeleteAsync(Guid id, CancellationToken cancellationToken)
    {
        await using var command = dataSource.CreateCommand("DELETE FROM query.code_source WHERE id = $1");
        command.Parameters.AddWithValue(id);

        return await command.ExecuteNonQueryAsync(cancellationToken) == 1;
    }

    private async Task<CodeSource?> FindOneAsync<T>(string where, T value, CancellationToken cancellationToken)
    {
        await using var command = dataSource.CreateCommand($"SELECT {_columns} FROM query.code_source WHERE {where}");
        command.Parameters.AddWithValue(value!);

        await using var reader = await command.ExecuteReaderAsync(cancellationToken);

        return await reader.ReadAsync(cancellationToken) ? Read(reader) : null;
    }

    private static void AddValues(NpgsqlCommand command, CodeSource source)
    {
        command.Parameters.AddWithValue(source.Id);
        command.Parameters.AddWithValue(source.Service);
        command.Parameters.AddWithValue(source.Provider.ToString());
        command.Parameters.AddWithValue((object?)source.ServerUrl?.AbsoluteUri ?? DBNull.Value);
        command.Parameters.AddWithValue(source.Repository);
        command.Parameters.AddWithValue(source.Branch);
        command.Parameters.AddWithValue(source.TracePrefix);
        command.Parameters.AddWithValue(source.RepositoryFolder);
        command.Parameters.AddWithValue((object?)source.TokenProtected ?? DBNull.Value);
        command.Parameters.AddWithValue(source.CreatedAt);
        command.Parameters.AddWithValue(source.UpdatedAt);
    }

    private static CodeSource Read(NpgsqlDataReader reader) =>
        new(
            Id: reader.GetGuid(0),
            Service: reader.GetString(1),
            Provider: Enum.Parse<CodeProvider>(reader.GetString(2)),
            ServerUrl: reader.IsDBNull(3) ? null : new Uri(reader.GetString(3)),
            Repository: reader.GetString(4),
            Branch: reader.GetString(5),
            TracePrefix: reader.GetString(6),
            RepositoryFolder: reader.GetString(7),
            TokenProtected: reader.IsDBNull(8) ? null : reader.GetString(8),
            CreatedAt: reader.GetFieldValue<DateTimeOffset>(9),
            UpdatedAt: reader.GetFieldValue<DateTimeOffset>(10));
}
