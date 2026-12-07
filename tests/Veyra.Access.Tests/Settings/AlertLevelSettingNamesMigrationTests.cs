using Npgsql;
using Veyra.Core.Schema;
using Veyra.Testing;

namespace Veyra.Access.Tests.Settings;

/// <summary>Saved thresholds of the alert rules take the names of the new levels (ADR 0061).</summary>
[Collection(PostgresGroup.Name)]
public class AlertLevelSettingNamesMigrationTests(PostgresFixture postgres)
{
    [Fact]
    public async Task Migrate_SettingsSavedWithTwoLevels_TakeTheNewNames()
    {
        await using var database = await postgres.CreateDatabaseAsync();
        await PostgresFixture.MigrateAsync(database, new UpTo(18));
        await SaveAsync(
            database,
            ("Veyra:Alerting:ErrorRate:CautionRatio", "0.02"),
            ("Veyra:Alerting:ErrorRate:WarningRatio", "0.1"),
            ("Veyra:Alerting:DiskFilling:CautionDays", "10"),
            ("Veyra:Alerting:DiskFilling:WarningDays", "0.5"),
            ("Veyra:Alerting:DatabaseLongQuery:CautionMinutes", "3"),
            ("Veyra:Alerting:DatabaseDeadlocks:CautionDeadlocks", "2"),
            ("Veyra:Alerting:DatabaseDeadlocks:WarningDeadlocks", "4"),
            ("Veyra:Alerting:CertificateExpiry:CautionDays", "45"),
            ("Veyra:Alerting:CertificateExpiry:WarningDays", "7"),
            ("Veyra:Alerting:Catalog:LogBackupAge:Caution", "60"),
            ("Veyra:Alerting:Catalog:LogBackupAge:Warning", "240"),
            ("Veyra:Storage:LogRetentionDays", "7"));

        await PostgresFixture.MigrateAsync(database, new AccessMigrations());

        Assert.Equal(
            new SortedDictionary<string, string>(StringComparer.Ordinal)
            {
                ["Veyra:Alerting:ErrorRate:WarningRatio"] = "0.02",
                ["Veyra:Alerting:ErrorRate:CriticalRatio"] = "0.1",
                ["Veyra:Alerting:DiskFilling:AdviceDays"] = "10",
                ["Veyra:Alerting:DiskFilling:WarningDays"] = "0.5",
                ["Veyra:Alerting:DiskFilling:CriticalDays"] = "0.5",
                ["Veyra:Alerting:DatabaseLongQuery:AdviceMinutes"] = "3",
                ["Veyra:Alerting:DatabaseDeadlocks:WarningDeadlocks"] = "2",
                ["Veyra:Alerting:CertificateExpiry:AdviceDays"] = "45",
                ["Veyra:Alerting:CertificateExpiry:WarningDays"] = "45",
                ["Veyra:Alerting:CertificateExpiry:CriticalDays"] = "7",
                ["Veyra:Alerting:Catalog:LogBackupAge:Warning"] = "60",
                ["Veyra:Alerting:Catalog:LogBackupAge:Critical"] = "240",
                ["Veyra:Storage:LogRetentionDays"] = "7",
            },
            await ReadAsync(database));
    }

    private static async Task SaveAsync(NpgsqlDataSource database, params (string Name, string Value)[] settings)
    {
        foreach (var (name, value) in settings)
        {
            await using var command = database.CreateCommand(
                "INSERT INTO access.setting (name, value, changed_at) VALUES ($1, $2, now())");
            command.Parameters.AddWithValue(name);
            command.Parameters.AddWithValue(value);
            await command.ExecuteNonQueryAsync();
        }
    }

    private static async Task<SortedDictionary<string, string>> ReadAsync(NpgsqlDataSource database)
    {
        await using var command = database.CreateCommand("SELECT name, value FROM access.setting");
        await using var reader = await command.ExecuteReaderAsync();
        var settings = new SortedDictionary<string, string>(StringComparer.Ordinal);

        while (await reader.ReadAsync())
        {
            settings.Add(reader.GetString(0), reader.GetString(1));
        }

        return settings;
    }

    // The Access module's migrations as a Veyra with two alert levels had them.
    private sealed class UpTo(int version) : ISchemaMigrationSource
    {
        public IReadOnlyList<SchemaMigration> GetMigrations() =>
            new AccessMigrations().GetMigrations().Where(migration => migration.Version <= version).ToList();
    }
}
