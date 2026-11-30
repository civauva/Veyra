using System.Text.Json;
using Npgsql;
using NpgsqlTypes;
using Veyra.Core.Overview;

namespace Veyra.Access.Overview;

/// <summary>
/// Reads and writes Overview layouts in <c>access.overview_layout</c> (ADR 0046): one row per person, and one default
/// row without an owner.
/// </summary>
/// <param name="dataSource">The PostgreSQL connection pool.</param>
/// <param name="clock">Stamps each save.</param>
internal sealed class OverviewLayoutStore(NpgsqlDataSource dataSource, TimeProvider clock)
{
    private static readonly JsonSerializerOptions _json = new(JsonSerializerDefaults.Web);

    /// <summary>Reads a person's own layout and the default, in one query.</summary>
    /// <param name="userId">The person.</param>
    /// <param name="cancellationToken">Cancels the query.</param>
    /// <returns>Their own tiles and the default's, each null when not saved.</returns>
    public async Task<(IReadOnlyList<OverviewTile>? Own, IReadOnlyList<OverviewTile>? Default)> ReadAsync(
        Guid userId,
        CancellationToken cancellationToken)
    {
        await using var command = dataSource.CreateCommand(
            """
            SELECT owner_id IS NOT NULL, tiles::text
            FROM access.overview_layout
            WHERE owner_id = $1 OR owner_id IS NULL
            """);
        command.Parameters.AddWithValue(userId);

        await using var reader = await command.ExecuteReaderAsync(cancellationToken);

        IReadOnlyList<OverviewTile>? own = null;
        IReadOnlyList<OverviewTile>? fallback = null;

        while (await reader.ReadAsync(cancellationToken))
        {
            var tiles = JsonSerializer.Deserialize<List<OverviewTile>>(reader.GetString(1), _json) ?? [];

            if (reader.GetBoolean(0))
            {
                own = tiles;
            }
            else
            {
                fallback = tiles;
            }
        }

        return (own, fallback);
    }

    /// <summary>Saves a person's own layout, or the default when <paramref name="userId"/> is null.</summary>
    /// <param name="userId">The person; null for the default.</param>
    /// <param name="tiles">The tiles, already checked against the catalogue.</param>
    /// <param name="cancellationToken">Cancels the write.</param>
    /// <returns>A task that completes once the layout is saved.</returns>
    public async Task SaveAsync(Guid? userId, IReadOnlyList<OverviewTile> tiles, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(tiles);

        // Each kind of row has its own unique index, so each upsert names its own.
        await using var command = dataSource.CreateCommand(
            userId is null
                ? """
                  INSERT INTO access.overview_layout (owner_id, tiles, updated_at)
                  VALUES (NULL, $1, $2)
                  ON CONFLICT ((true)) WHERE owner_id IS NULL
                  DO UPDATE SET tiles = EXCLUDED.tiles, updated_at = EXCLUDED.updated_at
                  """
                : """
                  INSERT INTO access.overview_layout (owner_id, tiles, updated_at)
                  VALUES ($3, $1, $2)
                  ON CONFLICT (owner_id) WHERE owner_id IS NOT NULL
                  DO UPDATE SET tiles = EXCLUDED.tiles, updated_at = EXCLUDED.updated_at
                  """);
        command.Parameters.AddWithValue(NpgsqlDbType.Jsonb, JsonSerializer.Serialize(tiles, _json));
        command.Parameters.AddWithValue(clock.GetUtcNow());

        if (userId is { } owner)
        {
            command.Parameters.AddWithValue(owner);
        }

        await command.ExecuteNonQueryAsync(cancellationToken);
    }

    /// <summary>Deletes a person's own layout, or the default when <paramref name="userId"/> is null.</summary>
    /// <param name="userId">The person; null for the default.</param>
    /// <param name="cancellationToken">Cancels the delete.</param>
    /// <returns>Whether there was one to delete.</returns>
    public async Task<bool> DeleteAsync(Guid? userId, CancellationToken cancellationToken)
    {
        await using var command = dataSource.CreateCommand(
            userId is null
                ? "DELETE FROM access.overview_layout WHERE owner_id IS NULL"
                : "DELETE FROM access.overview_layout WHERE owner_id = $1");

        if (userId is { } owner)
        {
            command.Parameters.AddWithValue(owner);
        }

        return await command.ExecuteNonQueryAsync(cancellationToken) > 0;
    }
}
