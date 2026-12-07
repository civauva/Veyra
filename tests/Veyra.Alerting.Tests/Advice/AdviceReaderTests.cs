using Npgsql;
using Veyra.Alerting.Advice;
using Veyra.Alerting.NPlusOne;
using Veyra.Core.Advice;
using Veyra.Core.Alerts;
using Veyra.Core.Jobs;
using Veyra.Core.Security;
using Veyra.Core.Telemetry;
using Veyra.Core.Things;
using Veyra.Core.Traces;
using Veyra.Testing;

namespace Veyra.Alerting.Tests.Advice;

/// <summary>The one read of the Advice list over its three tables (VEY-208, ADR 0067).</summary>
[Collection(PostgresGroup.Name)]
public class AdviceReaderTests(PostgresFixture postgres)
{
    private const string _server = "microsoft.sql_server sql-01";

    private static readonly DateTimeOffset _noon = new(2026, 12, 7, 12, 0, 0, TimeSpan.Zero);

    [Fact]
    public async Task ListAsync_EverySource_WarningsFirstThenLargestImpactThenNewest()
    {
        await using var database = await AlertingDatabase.CreateAsync(postgres);
        var reader = await SeedAsync(database);

        var page = await reader.ListAsync(Query(), CallerAccess.Everything, default);

        Assert.Equal(
            ["SqlServer:warning", "Tuning:0.4", "Tuning:0.1", "SqlServer:advice", "NPlusOne", "Alert"],
            page.Rows.Select(Label));
        Assert.Equal(6, page.Total);
        Assert.Null(page.Next);
    }

    [Fact]
    public async Task ListAsync_Newest_OrdersBySinceAlone()
    {
        await using var database = await AlertingDatabase.CreateAsync(postgres);
        var reader = await SeedAsync(database);

        var page = await reader.ListAsync(Query() with { Sort = AdviceSort.Newest }, CallerAccess.Everything, default);

        Assert.Equal(
            ["SqlServer:advice", "Tuning:0.1", "Tuning:0.4", "SqlServer:warning", "NPlusOne", "Alert"],
            page.Rows.Select(Label));
    }

    // The sort is named, since the theory's data cannot be of an internal type.
    [Theory]
    [InlineData("Impact")]
    [InlineData("Newest")]
    public async Task ListAsync_Cursor_PagesThroughEveryRowOnce(string order)
    {
        var sort = Enum.Parse<AdviceSort>(order);
        await using var database = await AlertingDatabase.CreateAsync(postgres);
        var reader = await SeedAsync(database);
        var whole = await reader.ListAsync(Query() with { Sort = sort }, CallerAccess.Everything, default);
        var paged = new List<string>();
        AdviceCursor? after = null;

        do
        {
            var page = await reader.ListAsync(
                Query() with { Sort = sort, After = after, Limit = 4 },
                CallerAccess.Everything,
                default);
            paged.AddRange(page.Rows.Select(row => row.Id));
            Assert.Equal(6, page.Total);
            after = page.Next;
        }
        while (after is not null);

        Assert.Equal(whole.Rows.Select(row => row.Id), paged);
    }

    [Fact]
    public async Task ListAsync_ResolvedWarningAndGone_AreNotAdvice()
    {
        await using var database = await AlertingDatabase.CreateAsync(postgres);
        var reader = new AdviceReader(database);
        await InsertAlertAsync(database, "disk-filling", AlertBlockKind.Host, "web-01", "/var", severity: 2);
        await InsertAlertAsync(database, "disk-filling", AlertBlockKind.Host, "web-02", "/var", resolved: true);
        var nPlusOne = new NPlusOneFindingStore(database);
        await nPlusOne.RecordAsync("production", "shop-api", [Call("/orders", "SELECT 1")], _noon, default);
        await nPlusOne.RecordAsync("production", "shop-api", [], _noon.AddMinutes(5), default);
        var findings = new FindingStore(database);
        await findings.ReplaceAsync(
            Set(FindingSources.SqlServer, _noon, Finding("cpu", AlertSeverity.Warning)),
            default);
        await findings.ReplaceAsync(Set(FindingSources.SqlServer, _noon.AddMinutes(15)), default);

        var page = await reader.ListAsync(Query(), CallerAccess.Everything, default);

        Assert.Empty(page.Rows);
        Assert.Empty(page.Things);
        Assert.Equal(0, page.Total);
    }

    [Fact]
    public async Task ListAsync_AreasThePersonMayNotView_LeaveTheirSourcesOut()
    {
        await using var database = await AlertingDatabase.CreateAsync(postgres);
        var reader = await SeedAsync(database);

        var alertsOnly = await reader.ListAsync(Query(), Access(AccessArea.Alerts), default);
        var databasesOnly = await reader.ListAsync(Query(), Access(AccessArea.Databases), default);
        var tracesAskedForDatabases = await reader.ListAsync(
            Query() with { Sources = [FindingSources.Tuning] },
            Access(AccessArea.Traces),
            default);

        Assert.Equal(["Alert"], alertsOnly.Rows.Select(row => row.Source));
        Assert.Equal(
            ["SqlServer", "SqlServer", "Tuning", "Tuning"],
            databasesOnly.Rows.Select(row => row.Source).Order());
        Assert.Empty(tracesAskedForDatabases.Rows);
    }

    [Fact]
    public async Task ListAsync_Scope_LeavesOutTheEnvironmentsAndBlocksThePersonDoesNotSee()
    {
        await using var database = await AlertingDatabase.CreateAsync(postgres);
        var reader = await SeedAsync(database);
        await InsertAlertAsync(database, "n-plus-one", AlertBlockKind.Service, "shop-api", "GET /cart", "staging");

        var production = await reader.ListAsync(
            Query(),
            Access(AccessArea.Alerts) with { Environments = new HashSet<string> { "production" } },
            default);
        var otherBlock = await reader.ListAsync(
            Query(),
            Access(AccessArea.Alerts, AccessArea.Traces, AccessArea.Databases) with
            {
                Blocks = new HashSet<string> { "service:production:billing" },
            },
            default);

        Assert.Equal(["production"], production.Rows.Select(row => row.Environment));
        Assert.Empty(otherBlock.Rows);
        Assert.Empty(otherBlock.Things);
    }

    [Fact]
    public async Task ListAsync_Thing_ReadsItsRows_AndTheThingsAreCountedWithoutIt()
    {
        await using var database = await AlertingDatabase.CreateAsync(postgres);
        var reader = await SeedAsync(database);

        var page = await reader.ListAsync(
            Query() with { Thing = new ThingId(ThingKinds.Database, "", _server) },
            CallerAccess.Everything,
            default);

        Assert.Equal(4, page.Total);
        Assert.All(page.Rows, row => Assert.Equal(_server, row.BlockName));
        Assert.Equal(
            [("database", "", _server, 4), ("service", "production", "shop-api", 2)],
            page.Things
                .Select(thing => (thing.ThingKind, thing.Environment, thing.BlockName, thing.Count))
                .OrderBy(thing => thing.ThingKind));
    }

    [Fact]
    public async Task ListAsync_KindAndEnvironment_KeepToThem()
    {
        await using var database = await AlertingDatabase.CreateAsync(postgres);
        var reader = await SeedAsync(database);

        var services = await reader.ListAsync(
            Query() with { Kind = ThingKinds.Service },
            CallerAccess.Everything,
            default);
        var staging = await reader.ListAsync(
            Query() with { Environment = "staging" },
            CallerAccess.Everything,
            default);

        Assert.Equal(["Alert", "NPlusOne"], services.Rows.Select(row => row.Source).Order());
        Assert.Empty(staging.Rows);
    }

    [Fact]
    public async Task ListAsync_AlertOfAJobRule_BelongsToTheJob()
    {
        await using var database = await AlertingDatabase.CreateAsync(postgres);
        var reader = new AdviceReader(database);
        await InsertAlertAsync(database, "db-job-overrun", AlertBlockKind.Database, _server, "Nightly", null);
        var job = JobIds.Encode(new JobKey(
            JobSource.SqlAgent,
            null,
            TelemetryBlock.Database("microsoft.sql_server", "sql-01"),
            "Nightly"));

        var jobs = await reader.ListAsync(Query() with { Kind = ThingKinds.Job }, CallerAccess.Everything, default);
        var byThing = await reader.ListAsync(
            Query() with { Thing = new ThingId(ThingKinds.Job, "", job) },
            CallerAccess.Everything,
            default);
        var server = await reader.ListAsync(
            Query() with { Thing = new ThingId(ThingKinds.Database, "", _server) },
            CallerAccess.Everything,
            default);

        var row = Assert.Single(jobs.Rows);
        Assert.Equal(("job", "Nightly", AdviceThings.AgentJob), (row.ThingKind, row.ThingPart, row.JobSource));
        Assert.Single(byThing.Rows);
        Assert.Empty(server.Rows);
    }

    [Fact]
    public async Task CountAsync_Thing_CountsTheRowsThePersonMaySee()
    {
        await using var database = await AlertingDatabase.CreateAsync(postgres);
        var reader = await SeedAsync(database);
        var shop = new ThingId(ThingKinds.Service, "production", "shop-api");

        Assert.Equal(2, await reader.CountAsync(shop, CallerAccess.Everything, default));
        Assert.Equal(1, await reader.CountAsync(shop, Access(AccessArea.Traces), default));
        Assert.Equal(0, await reader.CountAsync(shop, CallerAccess.Nobody, default));
        Assert.Equal(
            4,
            await reader.CountAsync(new ThingId(ThingKinds.Database, "", _server), CallerAccess.Everything, default));
    }

    // One row of each source on shop-api in production and on sql-01: an advice alert, an N+1 finding, a SQL Server
    // warning and advice, and two pieces of tuning advice with an impact.
    private static async Task<AdviceReader> SeedAsync(NpgsqlDataSource database)
    {
        await InsertAlertAsync(
            database,
            "n-plus-one",
            AlertBlockKind.Service,
            "shop-api",
            "GET /orders · SELECT 1",
            opened: _noon.AddHours(-5));

        await new NPlusOneFindingStore(database).RecordAsync(
            "production",
            "shop-api",
            [Call("/orders", "SELECT customers")],
            _noon.AddHours(-4),
            default);

        var findings = new FindingStore(database);
        await findings.ReplaceAsync(
            Set(FindingSources.SqlServer, _noon.AddHours(-3), Finding("warning", AlertSeverity.Warning)),
            default);
        await findings.ReplaceAsync(
            Set(
                FindingSources.SqlServer,
                _noon,
                Finding("warning", AlertSeverity.Warning),
                Finding("advice", AlertSeverity.Advice)),
            default);
        await findings.ReplaceAsync(
            Set(FindingSources.Tuning, _noon.AddHours(-2), Finding("0.4", AlertSeverity.Advice, 0.4)),
            default);
        await findings.ReplaceAsync(
            Set(
                FindingSources.Tuning,
                _noon.AddHours(-1),
                Finding("0.4", AlertSeverity.Advice, 0.4),
                Finding("0.1", AlertSeverity.Advice, 0.1)),
            default);

        return new AdviceReader(database);
    }

    private static string Label(AdviceRow row) => row.Source switch
    {
        "SqlServer" or "Tuning" => $"{row.Source}:{row.Title}",
        _ => row.Source,
    };

    private static AdviceQuery Query() => new([], null, null, null, AdviceSort.Impact, null, 50);

    private static CallerAccess Access(params AccessArea[] areas) => new(
        false,
        areas.ToDictionary(area => area, _ => AreaLevel.View),
        false,
        true,
        true,
        true,
        null,
        null,
        []);

    private static FindingSet Set(string source, DateTimeOffset at, params FoundFinding[] findings) =>
        new(source, null, AlertBlockKind.Database, _server, at, findings);

    // The title is the key, so a test names its rows by it.
    private static FoundFinding Finding(string key, AlertSeverity severity, double? impact = null) =>
        new(
            key,
            "ShopDb",
            key,
            "Why.",
            "Fix.",
            null,
            severity,
            impact,
            "/databases/microsoft.sql_server/sql-01/storage");

    private static RouteCall Call(string route, string target) => new(
        route,
        "GET",
        RouteCallKind.Database,
        target,
        RouteRequests: 40,
        Requests: 12,
        Calls: 240,
        MostPerRequest: 20,
        Total: TimeSpan.FromSeconds(3),
        P95: TimeSpan.FromMilliseconds(4));

    private static async Task InsertAlertAsync(
        NpgsqlDataSource database,
        string rule,
        AlertBlockKind kind,
        string block,
        string? part,
        string? environment = "production",
        short severity = 1,
        bool resolved = false,
        DateTimeOffset? opened = null)
    {
        await using var command = database.CreateCommand(
            """
            INSERT INTO alerting.alert
                (id, rule, environment, block_kind, block_name, part, severity, worst_severity, value, peak, threshold,
                 window_seconds, opened_at, updated_at, resolved_at)
            VALUES ($1, $2, $3, $4, $5, $6, $7, $7, 24, 24, 10, 300, $8, $8, $9)
            """);
        command.Parameters.Add(new NpgsqlParameter { Value = Guid.CreateVersion7() });
        command.Parameters.Add(new NpgsqlParameter { Value = rule });
        command.Parameters.Add(new NpgsqlParameter { Value = (object?)environment ?? DBNull.Value });
        command.Parameters.Add(new NpgsqlParameter { Value = AlertSubject.KindNameOf(kind) });
        command.Parameters.Add(new NpgsqlParameter { Value = block });
        command.Parameters.Add(new NpgsqlParameter { Value = (object?)part ?? DBNull.Value });
        command.Parameters.Add(new NpgsqlParameter { Value = severity });
        command.Parameters.Add(new NpgsqlParameter { Value = opened ?? _noon });
        command.Parameters.Add(new NpgsqlParameter { Value = resolved ? _noon.AddMinutes(1) : DBNull.Value });
        await command.ExecuteNonQueryAsync();
    }
}
