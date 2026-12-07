using Npgsql;
using Veyra.Core.Schema;
using Veyra.Testing;

namespace Veyra.Alerting.Tests.Routing;

/// <summary>Channels for a team or a person, areas, quiet hours, and follows in the database (ADR 0065).</summary>
[Collection(PostgresGroup.Name)]
public class WhoHearsAnAlertMigrationTests(PostgresFixture postgres)
{
    private static readonly DateTimeOffset _noon = new(2026, 12, 7, 12, 0, 0, TimeSpan.Zero);

    [Fact]
    public async Task Migrate_ExistingChannels_AreForEveryoneWithEveryAreaAndNoQuietHours()
    {
        var database = await postgres.CreateDatabaseAsync();
        await using (database)
        {
            await PostgresFixture.MigrateAsync(database, new UpTo(13));
            var channel = await InsertAsync(database, "#ops");

            await PostgresFixture.MigrateAsync(database, new AlertingMigrations());

            await using var command = database.CreateCommand(
                """
                SELECT team_id IS NULL, owner_user_id IS NULL, areas IS NULL, quiet_from IS NULL, quiet_weekends,
                       only_followed
                FROM alerting.channel WHERE id = $1
                """);
            command.Parameters.AddWithValue(channel);
            await using var reader = await command.ExecuteReaderAsync();
            await reader.ReadAsync();

            Assert.Equal(
                (true, true, true, true, false, false),
                (reader.GetBoolean(0), reader.GetBoolean(1), reader.GetBoolean(2), reader.GetBoolean(3),
                    reader.GetBoolean(4), reader.GetBoolean(5)));
        }
    }

    [Fact]
    public async Task Insert_ChannelForATeamAndAPerson_IsRefused()
    {
        await using var database = await AlertingDatabase.CreateAsync(postgres);

        var error = await Assert.ThrowsAsync<PostgresException>(
            () => InsertAsync(database, "both", team: Guid.NewGuid(), owner: Guid.NewGuid()));

        Assert.Equal("channel_team_or_owner_check", error.ConstraintName);
    }

    [Fact]
    public async Task Insert_QuietFromWithoutUntil_IsRefused()
    {
        await using var database = await AlertingDatabase.CreateAsync(postgres);

        var error = await Assert.ThrowsAsync<PostgresException>(
            () => InsertAsync(database, "half quiet", quietFrom: new TimeOnly(22, 0)));

        Assert.Equal("channel_quiet_check", error.ConstraintName);
    }

    [Fact]
    public async Task Insert_OwnedWebhook_IsRefused()
    {
        await using var database = await AlertingDatabase.CreateAsync(postgres);

        var error = await Assert.ThrowsAsync<PostgresException>(
            () => InsertAsync(database, "mine", owner: Guid.NewGuid(), kind: 1));

        Assert.Equal("channel_owned_is_email_check", error.ConstraintName);
    }

    [Fact]
    public async Task Insert_SecondChannelOfOnePerson_IsRefusedButTheirNameMayRepeatAShared()
    {
        await using var database = await AlertingDatabase.CreateAsync(postgres);
        var ana = Guid.NewGuid();
        await InsertAsync(database, "Ana", owner: ana);
        await InsertAsync(database, "ana");

        var error = await Assert.ThrowsAsync<PostgresException>(() => InsertAsync(database, "Ana again", owner: ana));

        Assert.Equal("channel_owner", error.ConstraintName);
    }

    [Fact]
    public async Task Insert_SameFollowTwice_IsRefusedByTheKey()
    {
        await using var database = await AlertingDatabase.CreateAsync(postgres);
        var ana = Guid.NewGuid();
        const string follow =
            """
            INSERT INTO alerting.follow (user_id, block_kind, environment, block_name, created_at)
            VALUES ($1, 'service', 'production', 'orders', $2)
            """;
        await ExecuteAsync(database, follow, ana, _noon);

        var error = await Assert.ThrowsAsync<PostgresException>(() => ExecuteAsync(database, follow, ana, _noon));

        Assert.Equal(PostgresErrorCodes.UniqueViolation, error.SqlState);
    }

    private static async Task<Guid> InsertAsync(
        NpgsqlDataSource database,
        string name,
        Guid? team = null,
        Guid? owner = null,
        TimeOnly? quietFrom = null,
        short kind = 2)
    {
        var id = Guid.CreateVersion7();
        await using var command = database.CreateCommand(
            owner is null && team is null && quietFrom is null
                ? """
                  INSERT INTO alerting.channel
                      (id, name, kind, enabled, send_critical, send_warning, send_resolved, webhook_url_protected,
                       email_recipients, created_at, updated_at)
                  VALUES ($1, $2, $3, true, true, true, true, CASE WHEN $3 = 1 THEN 'protected' END,
                          CASE WHEN $3 = 2 THEN ARRAY['ops@example.com'] END, $4, $4)
                  """
                : """
                  INSERT INTO alerting.channel
                      (id, name, kind, enabled, send_critical, send_warning, send_resolved, webhook_url_protected,
                       email_recipients, created_at, updated_at, team_id, owner_user_id, quiet_from, quiet_time_zone)
                  VALUES ($1, $2, $3, true, true, true, true, CASE WHEN $3 = 1 THEN 'protected' END,
                          CASE WHEN $3 = 2 THEN ARRAY['ops@example.com'] END, $4, $4, $5, $6, $7, 'UTC')
                  """);
        command.Parameters.AddWithValue(id);
        command.Parameters.AddWithValue(name);
        command.Parameters.AddWithValue(kind);
        command.Parameters.AddWithValue(_noon);

        if (owner is not null || team is not null || quietFrom is not null)
        {
            command.Parameters.AddWithValue(NpgsqlTypes.NpgsqlDbType.Uuid, (object?)team ?? DBNull.Value);
            command.Parameters.AddWithValue(NpgsqlTypes.NpgsqlDbType.Uuid, (object?)owner ?? DBNull.Value);
            command.Parameters.AddWithValue(NpgsqlTypes.NpgsqlDbType.Time, (object?)quietFrom ?? DBNull.Value);
        }

        await command.ExecuteNonQueryAsync();

        return id;
    }

    private static async Task ExecuteAsync(NpgsqlDataSource database, string sql, params object[] values)
    {
        await using var command = database.CreateCommand(sql);

        foreach (var value in values)
        {
            command.Parameters.AddWithValue(value);
        }

        await command.ExecuteNonQueryAsync();
    }

    // The Alerting module's migrations as a Veyra before ADR 0065 had them.
    private sealed class UpTo(int version) : ISchemaMigrationSource
    {
        public IReadOnlyList<SchemaMigration> GetMigrations() =>
            new AlertingMigrations().GetMigrations().Where(migration => migration.Version <= version).ToList();
    }
}
