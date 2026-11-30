using System.Text.Json;
using Npgsql;
using NpgsqlTypes;
using Veyra.Core.Security;

namespace Veyra.Access.Teams;

/// <summary>
/// The teams and who is in them, in the access schema (VEY-134, ADR 0047). Rules about what a team may hold live in
/// <see cref="TeamRules"/>; the store only reads and writes.
/// </summary>
/// <param name="dataSource">The PostgreSQL connection pool.</param>
internal sealed class TeamStore(NpgsqlDataSource dataSource)
{
    private const string _columns =
        "t.id, t.name, t.description, t.built_in, t.areas::text, t.simple_only, t.show_sql_text, t.show_log_bodies, "
        + "t.show_request_details, t.environments, t.blocks, t.sso_group";

    // PostgreSQL's error code for a violated unique constraint.
    private const string _uniqueViolation = "23505";

    /// <summary>Lists every team with its members, by name.</summary>
    /// <param name="cancellationToken">Cancels the read.</param>
    /// <returns>The teams.</returns>
    public async Task<IReadOnlyList<TeamWithMembers>> ListAsync(CancellationToken cancellationToken)
    {
        var teams = new List<Team>();

        await using (var command = dataSource.CreateCommand(
            $"SELECT {_columns} FROM access.team t ORDER BY t.built_in DESC, lower(t.name)"))
        await using (var reader = await command.ExecuteReaderAsync(cancellationToken))
        {
            while (await reader.ReadAsync(cancellationToken))
            {
                teams.Add(Read(reader));
            }
        }

        var members = new Dictionary<Guid, List<TeamMember>>();

        await using (var command = dataSource.CreateCommand(
            "SELECT team_id, user_id, from_group FROM access.team_member ORDER BY added_at"))
        await using (var reader = await command.ExecuteReaderAsync(cancellationToken))
        {
            while (await reader.ReadAsync(cancellationToken))
            {
                var teamId = reader.GetGuid(0);

                if (!members.TryGetValue(teamId, out var list))
                {
                    members[teamId] = list = [];
                }

                list.Add(new TeamMember(reader.GetGuid(1), reader.GetBoolean(2)));
            }
        }

        return [.. teams.Select(team => new TeamWithMembers(team, members.GetValueOrDefault(team.Id) ?? []))];
    }

    /// <summary>Finds a team.</summary>
    /// <param name="id">The team's ID.</param>
    /// <param name="cancellationToken">Cancels the read.</param>
    /// <returns>The team, or <see langword="null"/>.</returns>
    public async Task<Team?> FindAsync(Guid id, CancellationToken cancellationToken)
    {
        await using var command = dataSource.CreateCommand($"SELECT {_columns} FROM access.team t WHERE t.id = $1");
        command.Parameters.AddWithValue(id);
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);

        return await reader.ReadAsync(cancellationToken) ? Read(reader) : null;
    }

    /// <summary>The teams a person is in, by name.</summary>
    /// <param name="userId">The person's ID.</param>
    /// <param name="cancellationToken">Cancels the read.</param>
    /// <returns>Their teams.</returns>
    public async Task<IReadOnlyList<Team>> ForUserAsync(Guid userId, CancellationToken cancellationToken)
    {
        await using var command = dataSource.CreateCommand(
            $"""
            SELECT {_columns}
            FROM access.team t
            JOIN access.team_member m ON m.team_id = t.id
            WHERE m.user_id = $1
            ORDER BY t.built_in DESC, lower(t.name)
            """);
        command.Parameters.AddWithValue(userId);
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);
        var teams = new List<Team>();

        while (await reader.ReadAsync(cancellationToken))
        {
            teams.Add(Read(reader));
        }

        return teams;
    }

    /// <summary>Adds a team.</summary>
    /// <param name="team">The team.</param>
    /// <param name="now">The time of the change.</param>
    /// <param name="cancellationToken">Cancels the write.</param>
    /// <returns><see langword="false"/> when another team has its name or single sign-on group.</returns>
    public async Task<bool> InsertAsync(Team team, DateTimeOffset now, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(team);

        await using var command = dataSource.CreateCommand(
            """
            INSERT INTO access.team (
                id, name, description, built_in, areas, simple_only, show_sql_text, show_log_bodies,
                show_request_details, environments, blocks, sso_group, updated_at)
            VALUES ($1, $2, $3, false, $4, $5, $6, $7, $8, $9, $10, $11, $12)
            """);
        Bind(command, team, now);

        return await RunUniqueAsync(command, cancellationToken);
    }

    /// <summary>Changes a team's rules; its members stay.</summary>
    /// <param name="team">The team as it should be.</param>
    /// <param name="now">The time of the change.</param>
    /// <param name="cancellationToken">Cancels the write.</param>
    /// <returns><see langword="false"/> when another team has its name or single sign-on group.</returns>
    public async Task<bool> UpdateAsync(Team team, DateTimeOffset now, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(team);

        await using var command = dataSource.CreateCommand(
            """
            UPDATE access.team
            SET name = $2, description = $3, areas = $4, simple_only = $5, show_sql_text = $6, show_log_bodies = $7,
                show_request_details = $8, environments = $9, blocks = $10, sso_group = $11, updated_at = $12
            WHERE id = $1
            """);
        Bind(command, team, now);

        return await RunUniqueAsync(command, cancellationToken);
    }

    /// <summary>Deletes a team that is not built in; its members leave it.</summary>
    /// <param name="id">The team's ID.</param>
    /// <param name="cancellationToken">Cancels the write.</param>
    /// <returns>Whether a team was deleted.</returns>
    public async Task<bool> DeleteAsync(Guid id, CancellationToken cancellationToken)
    {
        await using var command = dataSource.CreateCommand(
            "DELETE FROM access.team WHERE id = $1 AND NOT built_in");
        command.Parameters.AddWithValue(id);

        return await command.ExecuteNonQueryAsync(cancellationToken) == 1;
    }

    /// <summary>Puts a person in a team by hand, or keeps them there.</summary>
    /// <param name="teamId">The team's ID.</param>
    /// <param name="userId">The person's ID.</param>
    /// <param name="now">The time of the change.</param>
    /// <param name="cancellationToken">Cancels the write.</param>
    /// <returns>Whether they were not in it before.</returns>
    public async Task<bool> AddMemberAsync(Guid teamId, Guid userId, DateTimeOffset now, CancellationToken cancellationToken)
    {
        // Added by hand, they stay even when the single sign-on group stops naming them.
        await using var command = dataSource.CreateCommand(
            """
            INSERT INTO access.team_member (team_id, user_id, from_group, added_at) VALUES ($1, $2, false, $3)
            ON CONFLICT (team_id, user_id) DO UPDATE SET from_group = false
            RETURNING (xmax = 0)
            """);
        command.Parameters.AddWithValue(teamId);
        command.Parameters.AddWithValue(userId);
        command.Parameters.AddWithValue(now);

        return await command.ExecuteScalarAsync(cancellationToken) is true;
    }

    /// <summary>Takes a person out of a team.</summary>
    /// <param name="teamId">The team's ID.</param>
    /// <param name="userId">The person's ID.</param>
    /// <param name="cancellationToken">Cancels the write.</param>
    /// <returns>Whether they were in it.</returns>
    public async Task<bool> RemoveMemberAsync(Guid teamId, Guid userId, CancellationToken cancellationToken)
    {
        await using var command = dataSource.CreateCommand(
            "DELETE FROM access.team_member WHERE team_id = $1 AND user_id = $2");
        command.Parameters.AddWithValue(teamId);
        command.Parameters.AddWithValue(userId);

        return await command.ExecuteNonQueryAsync(cancellationToken) == 1;
    }

    /// <summary>
    /// Follows a person's single sign-on groups: puts them in the teams of the groups the provider named, and takes
    /// them out of the teams whose group it no longer names, unless an Admin put them there by hand.
    /// </summary>
    /// <param name="userId">The person's ID.</param>
    /// <param name="groups">The groups the provider named at this sign-in.</param>
    /// <param name="now">The time of the sign-in.</param>
    /// <param name="cancellationToken">Cancels the write.</param>
    /// <returns>The names of the teams joined and left.</returns>
    public async Task<(IReadOnlyList<string> Joined, IReadOnlyList<string> Left)> FollowGroupsAsync(
        Guid userId,
        IReadOnlyCollection<string> groups,
        DateTimeOffset now,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(groups);

        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
        await using var transaction = await connection.BeginTransactionAsync(cancellationToken);
        var joined = new List<string>();
        var left = new List<string>();

        await using (var command = new NpgsqlCommand(
            """
            WITH added AS (
                INSERT INTO access.team_member (team_id, user_id, from_group, added_at)
                SELECT t.id, $1, true, $3 FROM access.team t WHERE t.sso_group = ANY($2)
                ON CONFLICT (team_id, user_id) DO NOTHING
                RETURNING team_id)
            SELECT t.name FROM access.team t JOIN added a ON a.team_id = t.id
            """,
            connection,
            transaction))
        {
            command.Parameters.AddWithValue(userId);
            command.Parameters.AddWithValue(groups.ToArray());
            command.Parameters.AddWithValue(now);
            await using var reader = await command.ExecuteReaderAsync(cancellationToken);

            while (await reader.ReadAsync(cancellationToken))
            {
                joined.Add(reader.GetString(0));
            }
        }

        await using (var command = new NpgsqlCommand(
            """
            WITH removed AS (
                DELETE FROM access.team_member m
                USING access.team t
                WHERE m.team_id = t.id AND m.user_id = $1 AND m.from_group
                  AND (t.sso_group IS NULL OR NOT (t.sso_group = ANY($2)))
                RETURNING t.name)
            SELECT name FROM removed
            """,
            connection,
            transaction))
        {
            command.Parameters.AddWithValue(userId);
            command.Parameters.AddWithValue(groups.ToArray());
            await using var reader = await command.ExecuteReaderAsync(cancellationToken);

            while (await reader.ReadAsync(cancellationToken))
            {
                left.Add(reader.GetString(0));
            }
        }

        await transaction.CommitAsync(cancellationToken);

        return (joined, left);
    }

    private static void Bind(NpgsqlCommand command, Team team, DateTimeOffset now)
    {
        var areas = team.Areas
            .Where(area => area.Value > AreaLevel.None)
            .ToDictionary(area => AccessAreas.Name(area.Key), area => AccessAreas.Name(area.Value));

        command.Parameters.AddWithValue(team.Id);
        command.Parameters.AddWithValue(team.Name);
        command.Parameters.AddWithValue((object?)team.Description ?? DBNull.Value);
        command.Parameters.Add(new NpgsqlParameter { Value = JsonSerializer.Serialize(areas), NpgsqlDbType = NpgsqlDbType.Jsonb });
        command.Parameters.AddWithValue(team.SimpleOnly);
        command.Parameters.AddWithValue(team.ShowSqlText);
        command.Parameters.AddWithValue(team.ShowLogBodies);
        command.Parameters.AddWithValue(team.ShowRequestDetails);
        command.Parameters.Add(Texts(team.Environments));
        command.Parameters.Add(Texts(team.Blocks));
        command.Parameters.AddWithValue((object?)team.SingleSignOnGroup ?? DBNull.Value);
        command.Parameters.AddWithValue(now);
    }

    private static NpgsqlParameter Texts(IReadOnlyList<string>? values) =>
        new() { Value = (object?)values?.ToArray() ?? DBNull.Value, NpgsqlDbType = NpgsqlDbType.Array | NpgsqlDbType.Text };

    private static async Task<bool> RunUniqueAsync(NpgsqlCommand command, CancellationToken cancellationToken)
    {
        try
        {
            return await command.ExecuteNonQueryAsync(cancellationToken) == 1;
        }
        catch (PostgresException exception) when (exception.SqlState == _uniqueViolation)
        {
            return false;
        }
    }

    private static Team Read(NpgsqlDataReader reader)
    {
        var areas = new Dictionary<AccessArea, AreaLevel>();

        foreach (var (name, level) in JsonSerializer.Deserialize<Dictionary<string, string>>(reader.GetString(4)) ?? [])
        {
            if (AccessAreas.TryParse(name, out var area) && AccessAreas.TryParseLevel(level, out var parsed))
            {
                areas[area] = parsed;
            }
        }

        return new Team(
            reader.GetGuid(0),
            reader.GetString(1),
            reader.IsDBNull(2) ? null : reader.GetString(2),
            reader.GetBoolean(3),
            areas,
            reader.GetBoolean(5),
            reader.GetBoolean(6),
            reader.GetBoolean(7),
            reader.GetBoolean(8),
            reader.IsDBNull(9) ? null : reader.GetFieldValue<string[]>(9),
            reader.IsDBNull(10) ? null : reader.GetFieldValue<string[]>(10),
            reader.IsDBNull(11) ? null : reader.GetString(11));
    }
}
