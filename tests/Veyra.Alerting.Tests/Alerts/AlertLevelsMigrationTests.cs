using Npgsql;
using Veyra.Core.Schema;
using Veyra.Testing;

namespace Veyra.Alerting.Tests.Alerts;

/// <summary>Moving alerts, incidents, and channels stored with two levels over to three (ADR 0061).</summary>
[Collection(PostgresGroup.Name)]
public class AlertLevelsMigrationTests(PostgresFixture postgres)
{
    private static readonly DateTimeOffset _noon = new(2026, 12, 1, 12, 0, 0, TimeSpan.Zero);

    [Fact]
    public async Task Migrate_AlertsStoredWithTwoLevels_TakeEachRulesNewLevel()
    {
        await using var database = await OldDatabaseAsync();
        var rules = new (string Rule, short Severity, short Worst, short Expected, short ExpectedWorst)[]
        {
            ("error-rate", 2, 2, 3, 3),
            ("latency-p95", 1, 2, 2, 3),
            ("n-plus-one", 1, 1, 1, 1),
            ("disk-filling", 1, 2, 1, 2),
            ("db-long-query", 2, 2, 2, 2),
            ("db-deadlocks", 2, 2, 2, 2),
            ("agent-loss", 2, 2, 2, 2),
            ("new-issue", 1, 1, 2, 2),
        };
        var ids = new List<Guid>();

        foreach (var (rule, severity, worst, _, _) in rules)
        {
            ids.Add(await InsertAlertAsync(database, rule, severity, worst));
        }

        await PostgresFixture.MigrateAsync(database, new AlertingMigrations());

        for (var index = 0; index < rules.Length; index++)
        {
            var (rule, _, _, expected, expectedWorst) = rules[index];
            var (severity, worst, events) = await ReadAlertAsync(database, ids[index]);

            Assert.Equal((rule, expected, expectedWorst), (rule, severity, worst));
            Assert.Equal((rule, expectedWorst), (rule, events.Max()));
        }
    }

    [Fact]
    public async Task Migrate_IncidentsAndChannels_DropAdviceAndRenameTheSwitches()
    {
        await using var database = await OldDatabaseAsync();
        var outage = await InsertAlertAsync(database, "error-rate", 2, 2);
        var repeated = await InsertAlertAsync(database, "n-plus-one", 1, 1);
        var alone = await InsertAlertAsync(database, "n-plus-one", 1, 1, "billing");
        var mixed = await InsertIncidentAsync(database, 2, outage, repeated);
        var adviceOnly = await InsertIncidentAsync(database, 1, alone);
        var channel = Guid.CreateVersion7();
        await ExecuteAsync(
            database,
            """
            INSERT INTO alerting.channel
                (id, name, kind, enabled, send_warning, send_caution, send_resolved, email_recipients, created_at,
                 updated_at)
            VALUES ($1, 'ops', 2, true, true, false, true, ARRAY['ops@example.com'], $2, $2)
            """,
            channel,
            _noon);
        await ExecuteAsync(
            database,
            """
            INSERT INTO alerting.delivery (event_id, channel_id, next_attempt_at)
            SELECT id, $2, $3 FROM alerting.alert_event WHERE alert_id = $1
            """,
            repeated,
            channel,
            _noon);

        await PostgresFixture.MigrateAsync(database, new AlertingMigrations());

        Assert.Equal(
            [(mixed, (short)3)],
            await ReadAsync(
                database,
                "SELECT id, severity FROM alerting.incident",
                reader => (reader.GetGuid(0), reader.GetInt16(1))));
        Assert.Equal(
            [outage],
            await ReadAsync(database, "SELECT alert_id FROM alerting.incident_alert", reader => reader.GetGuid(0)));
        Assert.DoesNotContain(
            adviceOnly,
            await ReadAsync(database, "SELECT id FROM alerting.incident", reader => reader.GetGuid(0)));
        Assert.Equal(
            [(true, false)],
            await ReadAsync(
                database,
                "SELECT send_critical, send_warning FROM alerting.channel",
                reader => (reader.GetBoolean(0), reader.GetBoolean(1))));
        Assert.Empty(await ReadAsync(database, "SELECT id FROM alerting.delivery", reader => reader.GetInt64(0)));
    }

    private async Task<NpgsqlDataSource> OldDatabaseAsync()
    {
        var database = await postgres.CreateDatabaseAsync();
        await PostgresFixture.MigrateAsync(database, new UpTo(10));

        return database;
    }

    // An alert with an opened event at its first level and, when it was worse once, an escalated and an eased event.
    private static async Task<Guid> InsertAlertAsync(
        NpgsqlDataSource database,
        string rule,
        short severity,
        short worst,
        string block = "orders")
    {
        var id = Guid.CreateVersion7();
        await ExecuteAsync(
            database,
            """
            INSERT INTO alerting.alert
                (id, rule, environment, block_kind, block_name, severity, worst_severity, value, peak, threshold,
                 window_seconds, opened_at, updated_at)
            VALUES ($1, $2, 'production', 'service', $3, $4, $5, 1, 1, 1, 300, $6, $6)
            """,
            id,
            rule,
            block,
            severity,
            worst,
            _noon);

        var levels = worst > severity ? new[] { (1, severity), (2, worst), (3, severity) } : [(1, severity)];

        foreach (var (kind, level) in levels)
        {
            await ExecuteAsync(
                database,
                "INSERT INTO alerting.alert_event (alert_id, kind, severity, value, at) VALUES ($1, $2, $3, 1, $4)",
                id,
                (short)kind,
                level,
                _noon);
        }

        return id;
    }

    private static async Task<Guid> InsertIncidentAsync(NpgsqlDataSource database, short severity, params Guid[] alerts)
    {
        var id = Guid.CreateVersion7();
        await ExecuteAsync(
            database,
            """
            INSERT INTO alerting.incident (id, environment, title, severity, state, opened_at, updated_at)
            VALUES ($1, 'production', 'orders', $2, 'open', $3, $3)
            """,
            id,
            severity,
            _noon);

        foreach (var alert in alerts)
        {
            await ExecuteAsync(
                database,
                "INSERT INTO alerting.incident_alert (alert_id, incident_id, joined_at) VALUES ($1, $2, $3)",
                alert,
                id,
                _noon);
        }

        return id;
    }

    private static async Task<(short Severity, short Worst, List<short> Events)> ReadAlertAsync(
        NpgsqlDataSource database,
        Guid id)
    {
        var alert = Assert.Single(
            await ReadAsync(
                database,
                $"SELECT severity, worst_severity FROM alerting.alert WHERE id = '{id}'",
                reader => (reader.GetInt16(0), reader.GetInt16(1))));
        var events = await ReadAsync(
            database,
            $"SELECT severity FROM alerting.alert_event WHERE alert_id = '{id}'",
            reader => reader.GetInt16(0));

        return (alert.Item1, alert.Item2, events);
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

    // The Alerting module's migrations as a Veyra with two alert levels had them.
    private sealed class UpTo(int version) : ISchemaMigrationSource
    {
        public IReadOnlyList<SchemaMigration> GetMigrations() =>
            new AlertingMigrations().GetMigrations().Where(migration => migration.Version <= version).ToList();
    }
}
