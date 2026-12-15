using Microsoft.Extensions.Logging.Abstractions;
using Npgsql;
using Veyra.Core.Activity;
using Veyra.Storage.Activity;
using Veyra.Testing;
using static Veyra.Storage.Tests.Activity.ActivityStoreTests;

namespace Veyra.Storage.Tests.Activity;

/// <summary>
/// A pick on a server's waits by hour lists the statements that waited in it (ADR 0058). These tests prove the
/// statements are added up from the live view's reads with their blocker, kept to the period and the wait types, and
/// that the read stays on the server's indexes of the days picked.
/// </summary>
[Collection(PostgresGroup.Name)]
public class WaitedStatementStoreTests(PostgresFixture postgres)
{
    private const string _server = "microsoft.sql_server sql-prod-01";

    private static readonly DateTimeOffset _now = new(2026, 11, 15, 12, 0, 0, TimeSpan.Zero);

    [Fact]
    public async Task ListAsync_Reads_AddUpEachStatementWithItsBlocker()
    {
        await using var database = await CreateAsync();
        var activity = new ActivityStore(database);

        // Two reads 30 seconds apart: session 87 holds a lock; 117 and 118 wait for it on one statement, 119 waits on
        // the disk on another, and an hour later 120 waits on the lock again, outside the period.
        for (var read = 0; read < 2; read++)
        {
            var at = _now.AddSeconds(read * 30);
            await activity.WriteAsync(
            [
                Server(at),
                Session(87, at) with { Program = "billing-job", Host = "app-01", Blocking = true, QueryHash = "0xB1", Text = "UPDATE dbo.Invoices" },
                Waiter(117, at, "LCK_M_U", 45_000 + (read * 30_000), "0xA1", blockedBy: 87),
                Waiter(118, at, "LCK_M_U", 5_000, "0xA1", blockedBy: 87),
                Waiter(119, at, "PAGEIOLATCH_SH", 200, "0xC1"),
            ],
            default);
        }

        await activity.WriteAsync([Server(_now.AddHours(1)), Waiter(120, _now.AddHours(1), "LCK_M_U", 9_000, "0xA1")], default);
        var store = new WaitedStatementStore(database);

        var all = await store.ListAsync(_server, _now, _now.AddMinutes(30), null, 1_000, WaitedOrder.MostWaited, null, 10, default);
        var locks = await store.ListAsync(_server, _now, _now.AddMinutes(30), ["LCK_M_U"], 1_000, WaitedOrder.MostWaited, null, 10, default);

        Assert.Equal(6, all.Read);
        Assert.Equal(["0xA1", "0xC1"], all.Statements.Select(statement => statement.QueryHash));
        var waited = all.Statements[0];

        // Each read counts at most the 30 seconds between reads: 30 + 30 for 117, 5 + 5 for 118.
        Assert.Equal((4, 2, TimeSpan.FromSeconds(70), TimeSpan.FromSeconds(75)), (
            waited.Samples,
            waited.Sessions,
            waited.Waited,
            waited.LongestWait));
        Assert.Equal(["LCK_M_U"], waited.WaitTypes);
        Assert.Equal(["0xPLAN"], waited.PlanHashes);
        Assert.Equal(
            new WaitBlocker(87, "billing-job", "app-01", "0xB1", "UPDATE dbo.Invoices", 4),
            waited.BlockedBy);
        Assert.Null(all.Statements[1].BlockedBy);
        Assert.Equal("0xA1", Assert.Single(locks.Statements).QueryHash);
    }

    [Fact]
    public async Task ListAsync_NothingWaited_SaysHowManyWereRead()
    {
        await using var database = await CreateAsync();

        var none = await new WaitedStatementStore(database).ListAsync(
            _server,
            _now,
            _now.AddHours(1),
            null,
            1_000,
            WaitedOrder.MostWaited,
            null,
            10,
            default);

        Assert.Equal(0, none.Read);
        Assert.Empty(none.Statements);
    }

    [Fact]
    public async Task CreateCommand_AnHour_ReadsOnlyTheServerIndexesOfThatDay()
    {
        await using var database = await CreateAsync();
        await new ActivityStore(database).WriteAsync([Server(_now), Waiter(117, _now, "LCK_M_U", 1_000, "0xA1")], default);
        await using (var analyze = database.CreateCommand("ANALYZE storage.db_session"))
        {
            await analyze.ExecuteNonQueryAsync();
        }

        await using var command = new WaitedStatementStore(database).CreateCommand(
            _server,
            _now,
            _now.AddHours(1),
            ["LCK_M_U"],
            100_000,
            new WaitedOrder(WaitedColumn.Sessions, true),
            null,
            100);
        var plan = await QueryPlan.ExplainAsync(database, command, [("enable_seqscan", "off")]);

        Assert.All(plan.Relations, relation => Assert.Equal("db_session_20261115", relation));
        Assert.NotEmpty(plan.Indexes);
        Assert.All(plan.Indexes, index => Assert.StartsWith("db_session_20261115_block_name_", index, StringComparison.Ordinal));
    }

    [Fact]
    public async Task ListAsync_SortedBySessions_FindsTheTopBeyondTheMostWaited()
    {
        await using var database = await CreateAsync();
        var store = await ThreeStatementsAsync(database);

        // 0xC3 waited least, so a cut to the two most waited would drop it before sorting by sessions.
        var bySessions = await store.ListAsync(
            _server,
            _now,
            _now.AddMinutes(30),
            null,
            1_000,
            new WaitedOrder(WaitedColumn.Sessions, true),
            null,
            2,
            default);
        var byLongestUp = await store.ListAsync(
            _server,
            _now,
            _now.AddMinutes(30),
            null,
            1_000,
            new WaitedOrder(WaitedColumn.Longest, false),
            null,
            2,
            default);
        var byPlans = await store.ListAsync(
            _server,
            _now,
            _now.AddMinutes(30),
            null,
            1_000,
            new WaitedOrder(WaitedColumn.Plans, true),
            null,
            2,
            default);

        Assert.Equal(["0xC3", "0xA1"], bySessions.Statements.Select(statement => statement.QueryHash));
        Assert.Equal(["0xC3", "0xB2"], byLongestUp.Statements.Select(statement => statement.QueryHash));
        // 0xA1 and 0xB2 run one plan each: the tie goes by query hash, so the same cut keeps the same one.
        Assert.Equal(["0xC3", "0xA1"], byPlans.Statements.Select(statement => statement.QueryHash));
    }

    [Fact]
    public async Task ListAsync_QueryHashes_KeepsThoseStatementsOfTheSameReads()
    {
        await using var database = await CreateAsync();
        var store = await ThreeStatementsAsync(database);

        var some = await store.ListAsync(
            _server,
            _now,
            _now.AddMinutes(30),
            null,
            1_000,
            WaitedOrder.MostWaited,
            ["0xC3", "0xB2"],
            10,
            default);

        Assert.Equal(5, some.Read);
        Assert.Equal(["0xB2", "0xC3"], some.Statements.Select(statement => statement.QueryHash));
    }

    [Fact]
    public async Task WaitedAsync_EveryStatement_HasItsTimeWaited()
    {
        await using var database = await CreateAsync();
        var store = await ThreeStatementsAsync(database);

        var waited = await store.WaitedAsync(_server, _now, _now.AddMinutes(30), null, 1_000, default);

        Assert.Equal(
            new Dictionary<string, TimeSpan>
            {
                ["0xA1"] = TimeSpan.FromSeconds(30),
                ["0xB2"] = TimeSpan.FromSeconds(20),
                ["0xC3"] = TimeSpan.FromSeconds(3),
            },
            waited);
    }

    [Fact]
    public async Task ListAsync_ACommandWithoutAQueryHash_ListsItByItsCommand()
    {
        await using var database = await CreateAsync();

        // SQL Server gives a backup no query hash: at 02:00 one backs up shop while a statement waits on the disk.
        await new ActivityStore(database).WriteAsync(
        [
            Server(_now),
            Waiter(61, _now, "ASYNC_IO_COMPLETION", 40_000, "") with
            {
                Command = "BACKUP DATABASE",
                Program = "SQLAgent - TSQL JobStep (Job 0x1F)",
                PlanHash = "",
                Text = "BACKUP DATABASE [shop] TO DISK = N'D:\\backup\\shop.bak'",
            },
            Waiter(62, _now, "ASYNC_IO_COMPLETION", 2_000, "0xA1"),
        ],
        default);
        var store = new WaitedStatementStore(database);

        var listed = await store.ListAsync(_server, _now, _now.AddMinutes(30), null, 1_000, WaitedOrder.MostWaited, null, 10, default);
        var waited = await store.WaitedAsync(_server, _now, _now.AddMinutes(30), null, 1_000, default);
        var kept = await store.ListAsync(_server, _now, _now.AddMinutes(30), null, 1_000, WaitedOrder.MostWaited, ["command:BACKUP DATABASE"], 10, default);

        var backup = listed.Statements[0];
        Assert.Equal(
            ("", "BACKUP DATABASE", "SQLAgent - TSQL JobStep (Job 0x1F)", "shop", TimeSpan.FromSeconds(30)),
            (backup.QueryHash, backup.Command, backup.Program, backup.Database, backup.Waited));
        Assert.Empty(backup.PlanHashes);
        Assert.Equal(("0xA1", ""), (listed.Statements[1].QueryHash, listed.Statements[1].Command));
        Assert.Equal(TimeSpan.FromSeconds(30), waited["command:BACKUP DATABASE"]);
        Assert.Equal("BACKUP DATABASE", Assert.Single(kept.Statements).Command);
    }

    [Fact]
    public void KeyOf_AStatementOrACommand_IsItsQueryHashOrItsCommand()
    {
        Assert.Equal(
            ("0xA1", "command:BACKUP DATABASE"),
            (WaitedStatement.KeyOf("0xA1", "SELECT"), WaitedStatement.KeyOf("", "BACKUP DATABASE")));
    }

    // One read: 0xA1 waited 30 s in one session, 0xB2 20 s in one, and 0xC3 1 s in each of three sessions on two plans.
    private static async Task<WaitedStatementStore> ThreeStatementsAsync(NpgsqlDataSource database)
    {
        await new ActivityStore(database).WriteAsync(
        [
            Server(_now),
            Waiter(101, _now, "LCK_M_U", 30_000, "0xA1"),
            Waiter(102, _now, "LCK_M_U", 20_000, "0xB2"),
            Waiter(103, _now, "LCK_M_U", 1_000, "0xC3"),
            Waiter(104, _now, "LCK_M_U", 1_000, "0xC3") with { PlanHash = "0xPLAN2" },
            Waiter(105, _now, "LCK_M_U", 1_000, "0xC3"),
        ],
        default);

        return new WaitedStatementStore(database);
    }

    private static SessionSample Waiter(
        int id,
        DateTimeOffset at,
        string type,
        long milliseconds,
        string queryHash,
        int blockedBy = 0) =>
        Session(id, at) with
        {
            RequestStatus = "suspended",
            Running = true,
            WaitType = type,
            WaitMilliseconds = milliseconds,
            QueryHash = queryHash,
            PlanHash = "0xPLAN",
            BlockedBy = blockedBy,
            Text = "SELECT * FROM dbo.Invoices WHERE CustomerId = @c",
            Database = "shop",
        };

    private async Task<NpgsqlDataSource> CreateAsync()
    {
        var database = await postgres.CreateMigratedDatabaseAsync(new StorageMigrations());
        await new ActivityPartitions(database, TimeProvider.System, NullLogger<ActivityPartitions>.Instance)
            .EnsureAsync(_now, default);

        return database;
    }
}
