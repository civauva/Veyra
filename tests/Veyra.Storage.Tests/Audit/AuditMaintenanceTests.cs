using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Time.Testing;
using Npgsql;
using Veyra.Core.Audit;
using Veyra.Storage.Audit;
using Veyra.Testing;

namespace Veyra.Storage.Tests.Audit;

/// <summary>The audit trail's hourly maintenance and daily check (ADR 0041).</summary>
[Collection(PostgresGroup.Name)]
public class AuditMaintenanceTests(PostgresFixture postgres)
{
    [Fact]
    public async Task RunOnceAsync_RetentionChanged_RecordsItOnceInTheTrail()
    {
        await using var database = await postgres.CreateMigratedDatabaseAsync(new StorageMigrations());
        var clock = new FakeTimeProvider(new DateTimeOffset(2026, 11, 30, 2, 0, 0, TimeSpan.Zero));
        var options = new StorageOptions();
        var store = new AuditStore(database, clock);
        var maintenance = Maintenance(store, options, clock);

        await maintenance.RunOnceAsync(default);
        options.AuditRetentionDays = 730;
        await maintenance.RunOnceAsync(default);
        await maintenance.RunOnceAsync(default);

        var now = clock.GetUtcNow();
        var records = await store.ListAsync(
            new AuditQuery(now.AddDays(-1), now.AddDays(1), null, VeyraAudit.Retention, null, null, null, 10),
            default);
        Assert.Equal(
            ["The audit trail is now kept 730 days, not 365.", "The audit trail is kept 365 days."],
            records.Select(record => record.Record.Body));
    }

    [Fact]
    public async Task RunOnceAsync_AfterThreeOClock_ChecksTheChainOnceADay()
    {
        await using var database = await postgres.CreateMigratedDatabaseAsync(new StorageMigrations());
        var clock = new FakeTimeProvider(new DateTimeOffset(2026, 11, 30, 2, 0, 0, TimeSpan.Zero));
        var store = new AuditStore(database, clock);
        var maintenance = Maintenance(store, new StorageOptions(), clock);

        await maintenance.RunOnceAsync(default);
        var beforeThree = await store.LatestCheckAsync(default);
        clock.Advance(TimeSpan.FromHours(1));
        await maintenance.RunOnceAsync(default);
        var first = await store.LatestCheckAsync(default);
        clock.Advance(TimeSpan.FromHours(1));
        await maintenance.RunOnceAsync(default);

        Assert.Null(beforeThree);
        Assert.NotNull(first);
        Assert.True(first.Intact);
        Assert.Equal(first, await store.LatestCheckAsync(default));
    }

    [Fact]
    public async Task RunOnceAsync_PartitionsFail_TheDaysCheckStillRuns()
    {
        await using var database = await postgres.CreateMigratedDatabaseAsync(new StorageMigrations());
        var clock = new FakeTimeProvider(new DateTimeOffset(2026, 11, 30, 4, 0, 0, TimeSpan.Zero));
        var store = new AuditStore(database, clock);
        var maintenance = Maintenance(store, new StorageOptions(), clock);

        // A partition under another name that overlaps next month makes creating next month's fail.
        await using (var command = database.CreateCommand(
            """
            CREATE TABLE storage.audit_record_stray PARTITION OF storage.audit_record
                FOR VALUES FROM ('2026-12-10 00:00:00+00') TO ('2026-12-11 00:00:00+00')
            """))
        {
            await command.ExecuteNonQueryAsync();
        }

        await Assert.ThrowsAsync<PostgresException>(() => maintenance.RunOnceAsync(default));

        Assert.NotNull(await store.LatestCheckAsync(default));
    }

    private static AuditMaintenance Maintenance(AuditStore store, StorageOptions options, FakeTimeProvider clock) =>
        new(store, new TestOptionsMonitor<StorageOptions>(options), clock, NullLogger<AuditMaintenance>.Instance);
}
