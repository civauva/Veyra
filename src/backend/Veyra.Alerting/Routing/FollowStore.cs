using Npgsql;
using Veyra.Core.Alerts;

namespace Veyra.Alerting.Routing;

/// <summary>
/// The things people follow, in <c>alerting.follow</c> (ADR 0065), and the cleanup of a person who is gone: their
/// follows and their own channel. There is no foreign key to Access's accounts, as modules own their schema.
/// </summary>
/// <param name="dataSource">The PostgreSQL connection pool.</param>
internal sealed class FollowStore(NpgsqlDataSource dataSource)
{
    /// <summary>Lists what one person follows.</summary>
    /// <param name="userId">The person.</param>
    /// <param name="cancellationToken">Cancels the query.</param>
    /// <returns>The blocks, by kind, environment, and name.</returns>
    public async Task<IReadOnlyList<FollowedBlock>> ListAsync(Guid userId, CancellationToken cancellationToken)
    {
        var all = await ListForAsync([userId], cancellationToken);

        return [.. all[userId]];
    }

    /// <summary>Lists what each of some people follows, in one query, for deciding who hears what.</summary>
    /// <param name="userIds">The people.</param>
    /// <param name="cancellationToken">Cancels the query.</param>
    /// <returns>Each person's blocks, by kind, environment, and name.</returns>
    public async Task<ILookup<Guid, FollowedBlock>> ListForAsync(
        IReadOnlyCollection<Guid> userIds,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(userIds);

        await using var command = dataSource.CreateCommand(
            """
            SELECT user_id, block_kind, environment, block_name
            FROM alerting.follow
            WHERE user_id = ANY($1)
            ORDER BY user_id, block_kind, environment, block_name
            """);
        command.Parameters.AddWithValue(userIds.ToArray());

        await using var reader = await command.ExecuteReaderAsync(cancellationToken);
        var rows = new List<(Guid User, FollowedBlock Block)>();

        while (await reader.ReadAsync(cancellationToken))
        {
            if (AlertSubject.TryParseKind(reader.GetString(1), out var kind))
            {
                rows.Add((reader.GetGuid(0), new FollowedBlock(kind, reader.GetString(2), reader.GetString(3))));
            }
        }

        return rows.ToLookup(row => row.User, row => row.Block);
    }

    /// <summary>Follows a block; following it again changes nothing.</summary>
    /// <param name="userId">The person.</param>
    /// <param name="block">The block.</param>
    /// <param name="at">When.</param>
    /// <param name="cancellationToken">Cancels the insert.</param>
    /// <returns>A task that completes when the block is followed.</returns>
    public async Task FollowAsync(
        Guid userId,
        FollowedBlock block,
        DateTimeOffset at,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(block);

        await using var command = dataSource.CreateCommand(
            """
            INSERT INTO alerting.follow (user_id, block_kind, environment, block_name, created_at)
            VALUES ($1, $2, $3, $4, $5)
            ON CONFLICT DO NOTHING
            """);
        command.Parameters.AddWithValue(userId);
        command.Parameters.AddWithValue(AlertSubject.KindNameOf(block.Kind));
        command.Parameters.AddWithValue(block.Environment);
        command.Parameters.AddWithValue(block.Name);
        command.Parameters.AddWithValue(at);

        await command.ExecuteNonQueryAsync(cancellationToken);
    }

    /// <summary>Stops following a block; a block not followed stays so.</summary>
    /// <param name="userId">The person.</param>
    /// <param name="block">The block.</param>
    /// <param name="cancellationToken">Cancels the delete.</param>
    /// <returns>A task that completes when the block is not followed.</returns>
    public async Task UnfollowAsync(Guid userId, FollowedBlock block, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(block);

        await using var command = dataSource.CreateCommand(
            """
            DELETE FROM alerting.follow
            WHERE user_id = $1 AND block_kind = $2 AND environment = $3 AND block_name = $4
            """);
        command.Parameters.AddWithValue(userId);
        command.Parameters.AddWithValue(AlertSubject.KindNameOf(block.Kind));
        command.Parameters.AddWithValue(block.Environment);
        command.Parameters.AddWithValue(block.Name);

        await command.ExecuteNonQueryAsync(cancellationToken);
    }

    /// <summary>
    /// Lists everyone who has a channel of their own or follows something, to find those who are gone.
    /// </summary>
    /// <param name="cancellationToken">Cancels the query.</param>
    /// <returns>Their user IDs.</returns>
    public async Task<IReadOnlyList<Guid>> ListPeopleAsync(CancellationToken cancellationToken)
    {
        await using var command = dataSource.CreateCommand(
            """
            SELECT user_id FROM alerting.follow
            UNION
            SELECT owner_user_id FROM alerting.channel WHERE owner_user_id IS NOT NULL
            """);
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);
        var people = new List<Guid>();

        while (await reader.ReadAsync(cancellationToken))
        {
            people.Add(reader.GetGuid(0));
        }

        return people;
    }

    /// <summary>
    /// Deletes what a person who is gone left: their follows and their own channel, with its messages.
    /// </summary>
    /// <param name="userId">The person.</param>
    /// <param name="cancellationToken">Cancels the deletes.</param>
    /// <returns>A task that completes when both are gone.</returns>
    public async Task DeletePersonAsync(Guid userId, CancellationToken cancellationToken)
    {
        await using var batch = dataSource.CreateBatch();
        batch.BatchCommands.Add(new NpgsqlBatchCommand("DELETE FROM alerting.follow WHERE user_id = $1")
        {
            Parameters = { new NpgsqlParameter { Value = userId } },
        });
        batch.BatchCommands.Add(new NpgsqlBatchCommand("DELETE FROM alerting.channel WHERE owner_user_id = $1")
        {
            Parameters = { new NpgsqlParameter { Value = userId } },
        });

        await batch.ExecuteNonQueryAsync(cancellationToken);
    }
}
