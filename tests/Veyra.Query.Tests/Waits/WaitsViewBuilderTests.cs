using Microsoft.Extensions.Time.Testing;
using Veyra.Core.Activity;
using Veyra.Core.Metrics;
using Veyra.Core.Security;
using Veyra.Core.Telemetry;
using Veyra.Query.Live;
using Veyra.Query.Metrics;
using Veyra.Query.Queries;
using Veyra.Query.Tests.Metrics;
using Veyra.Query.Waits;

namespace Veyra.Query.Tests.Waits;

public class WaitsViewBuilderTests
{
    // 12:04:20 UTC: a 15-minute range has one-minute steps from 11:50 to 12:04; waits are sent from 11:59.
    private static readonly DateTimeOffset _now = new(2026, 11, 10, 12, 4, 20, TimeSpan.Zero);
    private static readonly DateTimeOffset _baseline = new(2026, 11, 10, 11, 59, 0, TimeSpan.Zero);
    private static readonly TelemetryBlock _server = TelemetryBlock.Database("microsoft.sql_server", "sql-prod-01");

    private readonly FakeMetricSearch _store = new();
    private readonly FakeActivitySearch _activity = new();
    private readonly FakeWaitedStatements _waited = new();

    [Fact]
    public async Task ByHourAsync_ByType_ListsARowPerTypeMostWaitedFirstWithoutIdleWaits()
    {
        AddWaits("PAGEIOLATCH_SH", perSecond: 0.1);
        AddWaits("LCK_M_U", perSecond: 0.2);
        AddWaits("SLEEP_TASK", perSecond: 0.9);

        var waits = (await ByHourAsync(WaitsView.ByType, system: false))!;

        Assert.Equal(["LCK_M_U", "PAGEIOLATCH_SH"], waits.Rows.Select(row => row.Key));
        Assert.Equal(15, waits.Starts.Count);
        Assert.Equal(60, waits.BucketSeconds);

        var locks = waits.Rows[0];
        Assert.Equal((60d, 12d), (Math.Round(locks.Seconds, 6), Math.Round(locks.AverageSeconds!.Value, 6)));
        Assert.Equal(15, locks.Cells.Count);
        Assert.Null(locks.Cells[0]);
        Assert.Equal(12d, Math.Round(locks.Cells[waits.Starts.ToList().IndexOf(_baseline.AddMinutes(1))]!.Value, 6));
        Assert.Equal(SqlServerWaits.Explain("LCK_M_U").Simple, locks.Simple);
        Assert.False(locks.System);
        Assert.Equal(12d, Math.Round(waits.MaxSeconds, 6));
        Assert.Equal(2, waits.Total);
    }

    [Fact]
    public async Task ByHourAsync_System_ListsTheIdleWaitsMarked()
    {
        AddWaits("LCK_M_U", perSecond: 0.2);
        AddWaits("SLEEP_TASK", perSecond: 0.9);

        var waits = (await ByHourAsync(WaitsView.ByType, system: true))!;

        var idle = Assert.Single(waits.Rows, row => row.Key == "SLEEP_TASK");
        Assert.True(idle.System);
        Assert.Equal("SLEEP_TASK", waits.Rows[0].Key);
    }

    [Fact]
    public async Task ByHourAsync_ByCategory_AddsTheTypesOfACategoryUp()
    {
        AddWaits("LCK_M_U", perSecond: 0.2);
        AddWaits("LCK_M_X", perSecond: 0.1);
        AddWaits("PAGEIOLATCH_SH", perSecond: 0.05);

        var waits = (await ByHourAsync(WaitsView.ByCategory, system: false))!;

        var locks = waits.Rows[0];
        Assert.Equal(SqlServerWaits.Explain("LCK_M_U").Category, locks.Key);
        Assert.Equal(["LCK_M_U", "LCK_M_X"], locks.Types);
        Assert.Equal(90d, Math.Round(locks.Seconds, 6));
        Assert.Equal(locks.Category, locks.Simple);
    }

    [Fact]
    public async Task ByHourAsync_Limit_KeepsTheMostWaitedAndCountsAll()
    {
        AddWaits("LCK_M_U", perSecond: 0.2);
        AddWaits("PAGEIOLATCH_SH", perSecond: 0.1);

        var waits = (await ByHourAsync(WaitsView.ByType, system: false, limit: 1))!;

        Assert.Equal("LCK_M_U", Assert.Single(waits.Rows).Key);
        Assert.Equal(2, waits.Total);
    }

    [Fact]
    public async Task ByHourAsync_NoWaits_IsNull()
    {
        Assert.Null(await ByHourAsync(WaitsView.ByType, system: false));
    }

    [Fact]
    public async Task ByHourAsync_StepsAsked_HasThatManyStepsAtMost()
    {
        AddWaits("LCK_M_U", perSecond: 0.2);

        var waits = (await Builder().ByHourAsync(
            "microsoft.sql_server",
            "sql-prod-01",
            new MetricSpan("15m") { Steps = 12 },
            WaitsView.ByType,
            system: false,
            WaitsView.DefaultRows,
            default))!;

        Assert.Equal(300, waits.BucketSeconds);
        Assert.True(waits.Starts.Count <= 12);
    }

    [Fact]
    public async Task StatementsAsync_Pick_AsksForItsPeriodAndTypesAndAddsRunsAndAverage()
    {
        _waited.Statements.Add(Waited("0xA1", "SELECT * FROM dbo.Orders WHERE Id = @id", waitedSeconds: 30));
        AddStatement("0xA1", runs: 60);

        var from = _baseline;
        var statements = await StatementsAsync(from, _now, ["LCK_M_U"], WaitSort.Default, CallerAccess.Everything);

        Assert.Equal((_server.Name, from, _now), (_waited.Asked!.Value.Block, _waited.Asked.Value.From, _waited.Asked.Value.To));
        Assert.Equal(["LCK_M_U"], _waited.Asked.Value.Types!);
        Assert.Equal(WaitsViewBuilder.MaxSamples, statements.MaxRead);
        Assert.Equal("-waited", statements.Sort);

        var row = Assert.Single(statements.Statements);
        Assert.Equal((60L, 500d), (row.Runs, row.AverageWaitMs));
        Assert.Equal(30d, row.WaitedSeconds);
        Assert.Equal("SELECT * FROM dbo.Orders WHERE Id = @id", row.Text);
    }

    [Fact]
    public async Task StatementsAsync_NoRunsKnown_HasNoAverage()
    {
        _waited.Statements.Add(Waited("0xA1", "SELECT 1", waitedSeconds: 3));

        var row = Assert.Single((await StatementsAsync(_baseline, _now, null, WaitSort.Default, CallerAccess.Everything)).Statements);

        Assert.Null(row.Runs);
        Assert.Null(row.AverageWaitMs);
        Assert.Empty(row.Advice);
    }

    [Fact]
    public async Task StatementsAsync_Sort_OrdersOnTheServer()
    {
        _waited.Statements.Add(Waited("0xA1", "SELECT 1", waitedSeconds: 30, longestSeconds: 2));
        _waited.Statements.Add(Waited("0xB2", "SELECT 2", waitedSeconds: 10, longestSeconds: 9));
        Assert.True(WaitSort.TryParse("-longest", out var longest));

        var rows = (await StatementsAsync(_baseline, _now, null, longest!, CallerAccess.Everything)).Statements;

        Assert.Equal(["0xB2", "0xA1"], rows.Select(row => row.QueryHash));
        Assert.Equal(new WaitedOrder(WaitedColumn.Longest, true), _waited.Listed!.Value.Order);
    }

    [Theory]
    [InlineData("-runs")]
    [InlineData("average")]
    public async Task StatementsAsync_SortedByRuns_FindsTheTopBeyondTheHundredMostWaited(string order)
    {
        // A hundred statements waited longer; the least waited ran the most, so its average wait is the smallest.
        for (var index = 0; index < 100; index++)
        {
            var hash = $"0x{index:D3}";
            _waited.Statements.Add(Waited(hash, "SELECT 1", waitedSeconds: 1_000 - index));
            AddStatement(hash, runs: 10);
        }

        _waited.Statements.Add(Waited("0xZZZ", "SELECT 2", waitedSeconds: 1));
        AddStatement("0xZZZ", runs: 1_000_000);
        Assert.True(WaitSort.TryParse(order, out var sort));

        var rows = (await StatementsAsync(_baseline, _now, null, sort!, CallerAccess.Everything)).Statements;

        Assert.Equal("0xZZZ", rows[0].QueryHash);
        Assert.Equal(20, rows.Count);
        Assert.Equal(1_000_000L, rows[0].Runs);
    }

    [Theory]
    [InlineData("-waited")]
    [InlineData("-runs")]
    public async Task StatementsAsync_ACommandWithoutAQueryHash_IsListedByItsCommand(string order)
    {
        // A backup has no query hash, so it has no runs, plans, or advice, but it waited the most.
        _waited.Statements.Add(Waited("", "BACKUP DATABASE [shop] TO DISK = N'D:\\backup\\shop.bak'", waitedSeconds: 600) with
        {
            Command = "BACKUP DATABASE",
            Program = "SQLAgent - TSQL JobStep (Job 0x1F)",
            PlanHashes = [],
        });
        _waited.Statements.Add(Waited("0xA1", "SELECT 1", waitedSeconds: 3));
        AddStatement("0xA1", runs: 60);
        Assert.True(WaitSort.TryParse(order, out var sort));

        var rows = (await StatementsAsync(_baseline, _now, null, sort!, CallerAccess.Everything)).Statements;

        var backup = Assert.Single(rows, row => row.QueryHash.Length == 0);
        Assert.Equal(
            ("BACKUP DATABASE", "BACKUP DATABASE", "SQLAgent - TSQL JobStep (Job 0x1F)", 600d),
            (backup.Name, backup.Command, backup.Program, backup.WaitedSeconds));
        Assert.Null(backup.Runs);
        Assert.Empty(backup.Advice);
        // Most waited, the backup is first; by runs, it has none, so it is last.
        Assert.Equal(order == "-waited" ? ("", "0xA1") : ("0xA1", ""), (rows[0].QueryHash, rows[1].QueryHash));
    }

    [Fact]
    public async Task StatementsAsync_TeamsHideSqlText_HidesTheTextOfStatementAndBlocker()
    {
        _waited.Statements.Add(Waited("0xA1", "SELECT * FROM dbo.Orders", waitedSeconds: 30) with
        {
            BlockedBy = new WaitBlocker(73, "app", "web-1", "0xB2", "UPDATE dbo.Orders SET Total = 1", 4),
        });
        var noSql = CallerAccess.Everything with { IsAdmin = false, ShowSqlText = false };

        var row = Assert.Single((await StatementsAsync(_baseline, _now, null, WaitSort.Default, noSql)).Statements);

        Assert.Equal(SensitiveData.Hidden, row.Text);
        Assert.Equal(SensitiveData.Hidden, row.BlockedBy!.Text);
        Assert.Equal(73, row.BlockedBy.SessionId);
        Assert.NotEqual(SensitiveData.Hidden, row.Name);
    }

    private Task<Query.Waits.Api.WaitsByHourResponse?> ByHourAsync(string group, bool system, int limit = WaitsView.DefaultRows) =>
        Builder().ByHourAsync("microsoft.sql_server", "sql-prod-01", "15m", group, system, limit, default);

    private Task<Query.Waits.Api.WaitedStatementsResponse> StatementsAsync(
        DateTimeOffset from,
        DateTimeOffset to,
        IReadOnlyList<string>? types,
        WaitSort sort,
        CallerAccess access) =>
        Builder().StatementsAsync("microsoft.sql_server", "sql-prod-01", from, to, types, sort, 20, access, default);

    private WaitsViewBuilder Builder()
    {
        var clock = new FakeTimeProvider(_now);

        return new WaitsViewBuilder(_store, _waited, new QueriesViewBuilder(_store, _activity, clock), clock);
    }

    private static WaitedStatement Waited(string hash, string text, double waitedSeconds, double longestSeconds = 1) =>
        new(
            hash,
            "shop",
            text,
            Samples: 6,
            Sessions: 2,
            TimeSpan.FromSeconds(waitedSeconds),
            TimeSpan.FromSeconds(longestSeconds),
            ["0xP" + hash],
            ["LCK_M_U"],
            null);

    // The running total of a wait type, rising by the given seconds each second from 11:59.
    private void AddWaits(string type, double perSecond)
    {
        var series = _store.Add(new MetricSeries(
            0,
            SqlServerNames.WaitTime,
            MetricKind.Sum,
            "s",
            string.Empty,
            MetricTemporality.Cumulative,
            true,
            null,
            "production",
            null,
            new Dictionary<string, string>(),
            new Dictionary<string, string> { ["wait.type"] = type },
            _now.AddDays(-1),
            _now,
            _server));

        for (var minute = 0; minute <= 5; minute++)
        {
            _store.Point(series, _baseline.AddMinutes(minute), perSecond * 60 * minute);
        }
    }

    // A statement's runs as the agent sends them, in the minute after 12:00.
    private void AddStatement(string hash, double runs)
    {
        var series = _store.Add(new MetricSeries(
            0,
            "sqlserver.statement.executions",
            MetricKind.Gauge,
            "1",
            string.Empty,
            MetricTemporality.Unspecified,
            false,
            null,
            "production",
            null,
            new Dictionary<string, string>
            {
                ["db.system.name"] = "microsoft.sql_server",
                ["server.address"] = "sql-prod-01",
            },
            new Dictionary<string, string>
            {
                ["query_hash"] = hash,
                ["database_name"] = "shop",
                ["query_text"] = "SELECT 1",
                ["agent"] = "false",
                ["plan_hash"] = "0xP" + hash,
            },
            _now.AddDays(-1),
            _now,
            _server));

        _store.Point(series, _baseline.AddMinutes(1), runs);
    }
}
