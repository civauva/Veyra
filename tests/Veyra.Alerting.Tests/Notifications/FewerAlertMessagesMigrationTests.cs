using Npgsql;
using Veyra.Core.Schema;
using Veyra.Testing;

namespace Veyra.Alerting.Tests.Notifications;

/// <summary>Moving channels, incidents, and queued messages over to fewer alert messages (ADR 0064).</summary>
[Collection(PostgresGroup.Name)]
public class FewerAlertMessagesMigrationTests(PostgresFixture postgres)
{
    private static readonly DateTimeOffset _noon = new(2026, 12, 7, 12, 0, 0, TimeSpan.Zero);

    [Fact]
    public async Task Migrate_Channels_EmailBecomesPerIncidentAndWebhooksStayEveryAlert()
    {
        await using var database = await OldDatabaseAsync();
        var email = await InsertChannelAsync(database, "On-call", kind: 2);
        var webhook = await InsertChannelAsync(database, "#ops", kind: 1);

        await PostgresFixture.MigrateAsync(database, new AlertingMigrations());

        var channels = await ReadAsync(
            database,
            """
            SELECT id, send_mode, wait_critical_seconds, wait_warning_seconds, remind_seconds
            FROM alerting.channel
            """,
            reader => (
                reader.GetGuid(0),
                reader.GetInt16(1),
                reader.GetInt32(2),
                reader.GetInt32(3),
                reader.GetInt32(4)));
        Assert.Contains((email, (short)1, 120, 300, 14400), channels);
        Assert.Contains((webhook, (short)2, 0, 0, 0), channels);
    }

    [Fact]
    public async Task Migrate_Incidents_KeepTheirTitleAsTheFirstAndAreNotQuiet()
    {
        await using var database = await OldDatabaseAsync();
        var incident = Guid.CreateVersion7();
        await ExecuteAsync(
            database,
            """
            INSERT INTO alerting.incident (id, environment, title, severity, state, opened_at, updated_at)
            VALUES ($1, 'production', 'orders logs 6.2% errors', 3, 'open', $2, $2)
            """,
            incident,
            _noon);

        await PostgresFixture.MigrateAsync(database, new AlertingMigrations());

        Assert.Equal(
            [("orders logs 6.2% errors", true)],
            await ReadAsync(
                database,
                "SELECT first_title, quiet_since IS NULL FROM alerting.incident",
                reader => (reader.GetString(0), reader.GetBoolean(1))));
    }

    [Fact]
    public async Task Migrate_QueuedMessages_StayAboutTheirEventAndKeepTheirState()
    {
        await using var database = await OldDatabaseAsync();
        var channel = await InsertChannelAsync(database, "#ops", kind: 1);
        var alert = Guid.CreateVersion7();
        await ExecuteAsync(
            database,
            """
            INSERT INTO alerting.alert
                (id, rule, environment, block_kind, block_name, severity, worst_severity, value, peak, threshold,
                 window_seconds, opened_at, updated_at)
            VALUES ($1, 'error-rate', 'production', 'service', 'orders', 3, 3, 1, 1, 1, 300, $2, $2)
            """,
            alert,
            _noon);
        await ExecuteAsync(
            database,
            "INSERT INTO alerting.alert_event (alert_id, kind, severity, value, at) VALUES ($1, 1, 3, 1, $2)",
            alert,
            _noon);
        await ExecuteAsync(
            database,
            """
            INSERT INTO alerting.delivery (event_id, channel_id, next_attempt_at)
            SELECT id, $2, $3 FROM alerting.alert_event WHERE alert_id = $1
            """,
            alert,
            channel,
            _noon);

        await PostgresFixture.MigrateAsync(database, new AlertingMigrations());

        Assert.Equal(
            [(true, (short)0, true, true)],
            await ReadAsync(
                database,
                "SELECT event_id IS NOT NULL, state, incident_id IS NULL, skip_reason IS NULL FROM alerting.delivery",
                reader => (reader.GetBoolean(0), reader.GetInt16(1), reader.GetBoolean(2), reader.GetBoolean(3))));
    }

    [Fact]
    public async Task Migrate_Checks_RefuseAChoiceThatIsNotOffered()
    {
        await using var database = await OldDatabaseAsync();
        var channel = await InsertChannelAsync(database, "On-call", kind: 2);

        await PostgresFixture.MigrateAsync(database, new AlertingMigrations());

        await Assert.ThrowsAsync<PostgresException>(() => ExecuteAsync(
            database,
            "UPDATE alerting.channel SET wait_critical_seconds = 60 WHERE id = $1",
            channel));
        await Assert.ThrowsAsync<PostgresException>(() => ExecuteAsync(
            database,
            "UPDATE alerting.channel SET send_mode = 2 WHERE id = $1",
            channel));
    }

    private async Task<NpgsqlDataSource> OldDatabaseAsync()
    {
        var database = await postgres.CreateDatabaseAsync();
        await PostgresFixture.MigrateAsync(database, new UpTo(11));

        return database;
    }

    private static async Task<Guid> InsertChannelAsync(NpgsqlDataSource database, string name, short kind)
    {
        var id = Guid.CreateVersion7();
        await ExecuteAsync(
            database,
            """
            INSERT INTO alerting.channel
                (id, name, kind, enabled, send_critical, send_warning, send_resolved, webhook_url_protected,
                 email_recipients, created_at, updated_at)
            VALUES ($1, $2, $3, true, true, true, true,
                    CASE WHEN $3 = 1 THEN 'protected' END,
                    CASE WHEN $3 = 2 THEN ARRAY['ops@example.com'] END,
                    $4, $4)
            """,
            id,
            name,
            kind,
            _noon);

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

    private static async Task<List<T>> ReadAsync<T>(
        NpgsqlDataSource database,
        string sql,
        Func<NpgsqlDataReader, T> read)
    {
        await using var command = database.CreateCommand(sql);
        await using var reader = await command.ExecuteReaderAsync();
        var rows = new List<T>();

        while (await reader.ReadAsync())
        {
            rows.Add(read(reader));
        }

        return rows;
    }

    // The Alerting module's migrations as a Veyra before ADR 0064 had them.
    private sealed class UpTo(int version) : ISchemaMigrationSource
    {
        public IReadOnlyList<SchemaMigration> GetMigrations() =>
            new AlertingMigrations().GetMigrations().Where(migration => migration.Version <= version).ToList();
    }
}
