using Microsoft.Extensions.Time.Testing;
using Npgsql;
using Veyra.Core.Audit;
using Veyra.Storage.Audit;
using Veyra.Testing;

namespace Veyra.Storage.Tests.Audit;

/// <summary>The audit trail's store: chained, append-only, filtered on the server, and checkable (ADR 0041).</summary>
[Collection(PostgresGroup.Name)]
public class AuditStoreTests(PostgresFixture postgres)
{
    private static readonly DateTimeOffset _now = new(2026, 11, 30, 9, 0, 0, TimeSpan.Zero);

    private readonly FakeTimeProvider _clock = new(_now);

    [Fact]
    public async Task WriteAsync_TwoBatches_ChainsTheRecordsInTheirOrder()
    {
        await using var database = await CreateAsync();
        var store = Store(database);

        await store.WriteAsync([Record("ana.k"), Record("ivan.r")], default);
        await store.WriteAsync([Record("marko.p")], default);

        var records = (await store.ListAsync(Query(), default)).OrderBy(one => one.Sequence).ToList();
        Assert.Equal([1L, 2L, 3L], records.Select(one => one.Sequence));
        Assert.Equal(AuditChain.Genesis, records[0].PreviousHash);
        Assert.Equal(records[0].Hash, records[1].PreviousHash);
        Assert.Equal(records[1].Hash, records[2].PreviousHash);
        Assert.Equal(
            AuditChain.Hash(records[1].Hash, 3, records[2].ChainedAt, records[2].Record),
            records[2].Hash);
        Assert.Equal("marko.p", records[2].Record.Actor);
        Assert.Equal("Admin", records[2].Record.Attributes["role"]);
    }

    [Fact]
    public async Task Records_UpdateOrDelete_IsRefused()
    {
        await using var database = await CreateAsync();
        await Store(database).WriteAsync([Record("ana.k")], default);

        var update = await Assert.ThrowsAsync<PostgresException>(() =>
            ExecuteAsync(database, "UPDATE storage.audit_record SET actor = 'someone else'"));
        var delete = await Assert.ThrowsAsync<PostgresException>(() =>
            ExecuteAsync(database, "DELETE FROM storage.audit_record"));

        Assert.Contains("append-only", update.MessageText, StringComparison.Ordinal);
        Assert.Contains("append-only", delete.MessageText, StringComparison.Ordinal);
    }

    [Fact]
    public async Task ListAsync_Filters_AreAppliedOnTheServer()
    {
        await using var database = await CreateAsync();
        var store = Store(database);
        await store.WriteAsync(
        [
            Record("ana.k", "audit.role.granted", "user Marko.P"),
            Record("ana.k", "audit.role.revoked", "user ivan.r"),
            Record("ivan.r", "audit.record.deleted", "contract 771"),
            Record("ana.k", "audit.signin", null) with { ServiceName = "billing" },
        ], default);

        Assert.Equal(3, (await store.ListAsync(Query() with { Actor = "ana.k" }, default)).Count);
        Assert.Equal(2, (await store.ListAsync(Query() with { Action = "audit.role.*" }, default)).Count);
        Assert.Single(await store.ListAsync(Query() with { Action = "audit.role.granted" }, default));
        Assert.Equal(
            "audit.role.granted",
            Assert.Single(await store.ListAsync(Query() with { Target = "marko" }, default)).Record.Action);
        Assert.Equal(
            "audit.signin",
            Assert.Single(await store.ListAsync(Query() with { Service = "billing" }, default)).Record.Action);
        Assert.Empty(await store.ListAsync(Query() with { From = _now.AddHours(1), To = _now.AddHours(2) }, default));
    }

    [Fact]
    public async Task ListAsync_Pages_NewestFirst()
    {
        await using var database = await CreateAsync();
        var store = Store(database);
        await store.WriteAsync(
            Enumerable.Range(0, 5).Select(minute => Record("ana.k") with { Time = _now.AddMinutes(-minute) }).ToList(),
            default);

        var first = await store.ListAsync(Query() with { Limit = 2 }, default);
        var second = await store.ListAsync(Query() with { Limit = 2, Before = first[^1].Sequence }, default);

        Assert.Equal([1L, 2L], first.Select(one => one.Sequence));
        Assert.Equal([3L, 4L], second.Select(one => one.Sequence));
    }

    [Fact]
    public async Task CheckAsync_IntactChain_SaysSoAndKeepsTheResult()
    {
        await using var database = await CreateAsync();
        var store = Store(database);
        await store.WriteAsync([Record("ana.k"), Record("ivan.r"), Record("marko.p")], default);

        var check = await store.CheckAsync(default);

        Assert.True(check.Intact);
        Assert.Equal((3L, (long?)3, (long?)null), (check.Records, check.LastSequence, check.FirstBad));
        Assert.Equal((await store.GetAsync(3, default))!.Hash, check.LastHash);
        Assert.Equal(check, await store.LatestCheckAsync(default));
    }

    [Fact]
    public async Task CheckAsync_RecordChangedBehindVeyrasBack_NamesIt()
    {
        await using var database = await CreateAsync();
        var store = Store(database);
        await store.WriteAsync([Record("ana.k"), Record("ivan.r"), Record("marko.p")], default);

        // As someone with full access to the database could: switch the guard off, change a record, switch it on.
        await ExecuteAsync(
            database,
            """
            ALTER TABLE storage.audit_record DISABLE TRIGGER USER;
            UPDATE storage.audit_record SET actor = 'nobody' WHERE sequence = 2;
            ALTER TABLE storage.audit_record ENABLE TRIGGER USER;
            """);
        var check = await store.CheckAsync(default);

        Assert.False(check.Intact);
        Assert.Equal(2, check.FirstBad);
    }

    [Fact]
    public async Task CheckAsync_RecordRemovedBehindVeyrasBack_NamesTheGap()
    {
        await using var database = await CreateAsync();
        var store = Store(database);
        await store.WriteAsync([Record("ana.k"), Record("ivan.r"), Record("marko.p")], default);

        await ExecuteAsync(
            database,
            """
            ALTER TABLE storage.audit_record DISABLE TRIGGER USER;
            DELETE FROM storage.audit_record WHERE sequence = 2;
            ALTER TABLE storage.audit_record ENABLE TRIGGER USER;
            """);
        var check = await store.CheckAsync(default);

        Assert.False(check.Intact);
        Assert.Equal(3, check.FirstBad);
    }

    [Fact]
    public async Task CheckAsync_NewestRecordRemovedBehindVeyrasBack_NamesTheMissingTail()
    {
        await using var database = await CreateAsync();
        var store = Store(database);
        await store.WriteAsync([Record("ana.k"), Record("ivan.r"), Record("marko.p")], default);

        await ExecuteAsync(
            database,
            """
            ALTER TABLE storage.audit_record DISABLE TRIGGER USER;
            DELETE FROM storage.audit_record WHERE sequence = 3;
            ALTER TABLE storage.audit_record ENABLE TRIGGER USER;
            """);
        var check = await store.CheckAsync(default);

        Assert.False(check.Intact);
        Assert.Equal(3, check.FirstBad);
    }

    [Fact]
    public async Task WriteAsync_RecordFromTheFuture_IsKeptAtTheTimeItArrivedWithTheTimeItClaimed()
    {
        await using var database = await CreateAsync();
        var store = Store(database);
        var claimed = _now.AddYears(5);

        await store.WriteAsync([Record("ana.k") with { Time = claimed }], default);

        var record = Assert.Single(await store.ListAsync(Query(), default)).Record;
        Assert.Equal(_now, record.Time);
        Assert.Equal(claimed.ToString("O"), record.Attributes["audit.claimed_time"]);
        Assert.True((await store.CheckAsync(default)).Intact);
    }

    [Fact]
    public async Task WriteAsync_RecordAFewMinutesAhead_KeepsItsOwnTime()
    {
        await using var database = await CreateAsync();
        var store = Store(database);

        await store.WriteAsync([Record("ana.k") with { Time = _now.AddMinutes(2) }], default);

        Assert.Equal(_now.AddMinutes(2), Assert.Single(await store.ListAsync(Query(), default)).Record.Time);
    }

    [Fact]
    public async Task EnsurePartitionsAsync_DefaultPartitionHoldsNextMonth_LeavesThatMonthThereAndGoesOn()
    {
        await using var database = await CreateAsync();
        var store = Store(database);
        await ExecuteAsync(
            database,
            """
            ALTER TABLE storage.audit_record DISABLE TRIGGER USER;
            INSERT INTO storage.audit_record (sequence, chained_at, time, service_name, action, body, attributes,
                resource_attributes, previous_hash, hash)
            VALUES (99, '2026-12-15 00:00:00+00', '2026-12-15 00:00:00+00', 'old', 'audit.x', '', '{}', '{}', 'a', 'b');
            ALTER TABLE storage.audit_record ENABLE TRIGGER USER;
            """);

        var stayed = await store.EnsurePartitionsAsync(default);

        Assert.Equal([new DateOnly(2026, 12, 1)], stayed);
    }

    [Fact]
    public async Task ApplyRetentionAsync_OldMonth_IsDroppedAndTheChainStaysCheckable()
    {
        await using var database = await CreateAsync();
        var clock = new FakeTimeProvider(new DateTimeOffset(2025, 9, 15, 12, 0, 0, TimeSpan.Zero));
        var store = new AuditStore(database, clock);
        await store.EnsurePartitionsAsync(default);
        await store.WriteAsync([Record("ana.k"), Record("ivan.r")], default);
        clock.SetUtcNow(_now);
        await store.EnsurePartitionsAsync(default);
        await store.WriteAsync([Record("marko.p")], default);

        var dropped = await store.ApplyRetentionAsync(365, default);
        var check = await store.CheckAsync(default);

        // September and the empty October of 2025 end more than a year ago.
        Assert.Equal(2, dropped);
        Assert.True(check.Intact);
        Assert.Equal(1, check.Records);
        Assert.Equal("marko.p", Assert.Single(await store.ListAsync(Query() with { From = _now.AddYears(-2) }, default))
            .Record.Actor);
    }

    [Fact]
    public async Task WriteAsync_TwoWritersAtOnce_NeverForkTheChain()
    {
        await using var database = await CreateAsync();
        var one = Store(database);
        var other = Store(database);

        await Task.WhenAll(
            Enumerable.Range(0, 20).Select(index => (index % 2 == 0 ? one : other)
                .WriteAsync([Record($"user-{index}")], default)));

        var check = await one.CheckAsync(default);
        Assert.True(check.Intact);
        Assert.Equal(20, check.Records);
    }

    private AuditStore Store(NpgsqlDataSource database) => new(database, _clock);

    private Task<NpgsqlDataSource> CreateAsync() => postgres.CreateMigratedDatabaseAsync(new StorageMigrations());

    private static async Task ExecuteAsync(NpgsqlDataSource database, string sql)
    {
        await using var command = database.CreateCommand(sql);
        await command.ExecuteNonQueryAsync();
    }

    private static AuditQuery Query() =>
        new(_now.AddDays(-1), _now.AddDays(1), null, null, null, null, null, 100);

    private static AuditRecord Record(string actor, string action = "audit.role.granted", string? target = "user x") =>
        AuditChainTests.Record() with
        {
            Time = _now.AddMinutes(-10),
            Actor = actor,
            Action = action,
            Target = target,
        };
}
