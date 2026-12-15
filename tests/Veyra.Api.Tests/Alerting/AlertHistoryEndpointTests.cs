using System.Globalization;
using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.DependencyInjection;
using Veyra.Alerting.Alerts;
using Veyra.Alerting.Catalog;
using Veyra.Alerting.ErrorRates;
using Veyra.Core.Alerts;
using Veyra.Core.Telemetry;
using Veyra.Core.Time;
using Veyra.Testing;

namespace Veyra.Api.Tests.Alerting;

/// <summary>The Alerts screen's endpoints and alerts about hosts (ADR 0012).</summary>
[Collection(PostgresGroup.Name)]
public class AlertHistoryEndpointTests(PostgresFixture postgres)
{
    [Fact]
    public async Task ListAndSummary_AfterTheRuleFires_ShowTheAlert()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        await factory.Services.GetRequiredService<ILogWriter>().WriteAsync(Records("payments-gateway"), CancellationToken.None);
        await factory.Services.GetRequiredService<ErrorRateEvaluator>().EvaluateAsync(CancellationToken.None);

        var list = await admin.GetFromJsonAsync<AlertList>("/api/v1/alerts");
        var summary = await admin.GetFromJsonAsync<Summary>("/api/v1/alerts/summary?days=7");

        var alert = Assert.Single(list!.Items);
        Assert.Equal(("error-rate", "Critical", "Critical"), (alert.Rule, alert.Severity, alert.Worst));
        Assert.Equal(new Block("service", "payments-gateway", null, "service:production/payments-gateway"), alert.Block);
        Assert.Null(alert.ResolvedAt);
        Assert.Null(list.Next);
        Assert.Equal((1, 1, 1, 1, 0), (summary!.Open, summary.OpenCriticals, summary.Total, summary.Criticals, summary.Resolved));
        Assert.Equal(7, summary.Days.Count);
        Assert.Equal((1, "Critical"), (summary.Days[^1].Count, summary.Days[^1].Worst));
        Assert.Equal(1, summary.Rules.Single(rule => rule.Rule == "error-rate").Count);
        Assert.Equal(21 + RuleCatalog.All.Count, summary.Rules.Count);
    }

    [Fact]
    public async Task List_Day_ListsTheAlertsOpenedFromItsMidnightToTheNext()
    {
        var today = DateOnly.FromDateTime(_fixedNow.UtcDateTime);
        var midnight = new DateTimeOffset(today.ToDateTime(TimeOnly.MinValue), TimeSpan.Zero);

        var listed = await ListedAsync(
            [Opened("at-midnight", midnight), Opened("just-before", midnight.AddSeconds(-1))],
            Of(today),
            Of(today.AddDays(-1)),
            Of(today.AddDays(1)),
            Of(today.AddDays(-30)));

        Assert.Equal(["at-midnight"], listed[0]);
        Assert.Equal(["just-before"], listed[1]);
        Assert.Empty(listed[2]);
        Assert.Empty(listed[3]);
    }

    [Fact]
    public async Task List_FromTo_ListsTheAlertsOpenedInThatWindowWhateverTheirDay()
    {
        // A chart's range, which is not whole days: a day of the zone would cut it at midnight (VEY-232).
        var from = Uri.EscapeDataString(_fixedNow.AddHours(-30).ToString("O", CultureInfo.InvariantCulture));
        var to = Uri.EscapeDataString(_fixedNow.AddHours(-1).ToString("O", CultureInfo.InvariantCulture));

        var listed = await ListedAsync(
            [
                Opened("inside", _fixedNow.AddHours(-29)),
                Opened("before", _fixedNow.AddHours(-31)),
                Opened("after", _fixedNow.AddMinutes(-30)),
            ],
            $"/api/v1/alerts?from={from}&to={to}");

        Assert.Equal(["inside"], listed[0]);
    }

    [Fact]
    public async Task List_DayInAZone_CountsTheDaysOfThatZone()
    {
        var auckland = TimeZoneInfo.FindSystemTimeZoneById("Pacific/Auckland");
        var midnight = TimeZones.LocalMidnight(_fixedNow, auckland, 0);
        var today = TimeZones.LocalDay(_fixedNow, auckland);
        const string zone = "&timeZone=Pacific%2FAuckland";

        // Half an hour either side of Auckland's midnight: two days there, one day in UTC.
        var listed = await ListedAsync(
            [Opened("after", midnight.AddMinutes(30)), Opened("before", midnight.AddMinutes(-30))],
            Of(today) + zone,
            Of(today.AddDays(-1)) + zone,
            Of(DateOnly.FromDateTime(midnight.UtcDateTime)));

        Assert.Equal(["after"], listed[0]);
        Assert.Equal(["before"], listed[1]);
        Assert.Equal(["after", "before"], listed[2]);
    }

    [Fact]
    public async Task List_FirstDayOfThePeriod_AlsoHoldsTheAlertsOpenedBeforeIt()
    {
        var today = DateOnly.FromDateTime(_fixedNow.UtcDateTime);
        var first = today.AddDays(-6);

        // Still open, so the period of 7 days holds it; the summary counts it on the period's first day.
        var listed = await ListedAsync(
            [
                Opened("long", _fixedNow.AddDays(-10)),
                Opened("first", new DateTimeOffset(first.ToDateTime(new TimeOnly(12, 0)), TimeSpan.Zero)),
            ],
            Of(first),
            Of(first.AddDays(1)),
            Of(today.AddDays(-10)));

        Assert.Equal(["first", "long"], listed[0]);
        Assert.Empty(listed[1]);
        Assert.Empty(listed[2]);
    }

    [Fact]
    public async Task Catalog_EachRule_SaysWhatItMeansAndHowToFixIt()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();

        var catalog = await admin.GetFromJsonAsync<List<CatalogEntry>>("/api/v1/alerts/catalog");

        Assert.Equal(RuleCatalog.All.Count, catalog!.Count);
        Assert.All(catalog, rule => Assert.NotEmpty(rule.Steps));
        var integrity = catalog.Single(rule => rule.Id == "db-checkdb-age");
        Assert.Contains("corrupt", integrity.Meaning, StringComparison.Ordinal);
        Assert.Contains(integrity.Steps, step => step.Script?.Contains("DBCC CHECKDB", StringComparison.Ordinal) == true);
    }

    [Fact]
    public async Task HostAlert_IsListedByKindWithItsDiskDetailsAndLightsAHostBlock()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        var now = DateTimeOffset.UtcNow;
        var disk = new AlertState(
            Guid.CreateVersion7(),
            AlertRules.DiskFilling,
            "production",
            AlertSubject.Host("web-01", "/"),
            AlertSeverity.Warning,
            9.2,
            9.2,
            14,
            TimeSpan.FromDays(1),
            now.AddHours(-4),
            now,
            null);
        await factory.Services.GetRequiredService<AlertStore>().InsertAsync(disk, CancellationToken.None);

        var hosts = await admin.GetFromJsonAsync<AlertList>("/api/v1/alerts?kind=host&q=web");
        var services = await admin.GetFromJsonAsync<AlertList>("/api/v1/alerts?kind=service");
        var exact = await admin.GetFromJsonAsync<AlertList>(
            "/api/v1/alerts?kind=host&block=web-01&part=%2F&order=worst");
        var other = await admin.GetFromJsonAsync<AlertList>("/api/v1/alerts?kind=host&block=web&order=worst");
        var details = await admin.GetFromJsonAsync<Details>($"/api/v1/alerts/{disk.Id}");
        var home = await admin.GetFromJsonAsync<Home>("/api/v1/home");

        Assert.Equal(disk.Id, Assert.Single(hosts!.Items).Id);
        Assert.Empty(services!.Items);
        Assert.Equal(disk.Id, Assert.Single(exact!.Items).Id);
        Assert.Empty(other!.Items);
        Assert.Equal(new Block("host", "web-01", "/", "host:production/web-01"), details!.Block);
        Assert.Null(details.Service);
        Assert.True(details.LowerIsWorse);
        Assert.Equal("/", details.Disk!.Mountpoint);
        Assert.Null(details.Disk.Ratio);
        Assert.Null(details.Series);
        var block = Assert.Single(home!.Blocks, one => one.Kind == "host");
        Assert.Equal(("host:production/web-01", "Warning"), (block.Id, block.Health));
        Assert.Equal(("host", "web-01", "/"), (home.Alerts[0].Kind, home.Alerts[0].Name, home.Alerts[0].Part));
    }

    [Fact]
    public async Task Areas_DatabaseAlert_LeadsWithItsAreaAndTellsTheAreaOnTheListToo()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        var now = DateTimeOffset.UtcNow;
        var backup = new AlertState(
            Guid.CreateVersion7(),
            "db-backup-age",
            "production",
            AlertSubject.Database("microsoft.sql_server sql-prod-01", "shop"),
            AlertSeverity.Critical,
            30,
            30,
            26,
            TimeSpan.FromMinutes(5),
            now.AddHours(-1),
            now,
            null);
        await factory.Services.GetRequiredService<AlertStore>().InsertAsync(backup, CancellationToken.None);

        var areas = await admin.GetFromJsonAsync<JsonElement>(
            "/api/v1/alerts/areas?block=microsoft.sql_server%20sql-prod-01&area=blocking&area=databases");
        var list = await admin.GetFromJsonAsync<JsonElement>("/api/v1/alerts?kind=database");
        using var unknown = await admin.GetAsync(new Uri("/api/v1/alerts/areas?block=x&area=planet", UriKind.Relative));

        Assert.Equal(2, areas.GetArrayLength());
        Assert.Equal(
            ("databases", "Critical"),
            (areas[0].GetProperty("area").GetString(), areas[0].GetProperty("health").GetString()));
        Assert.Equal(backup.Id, areas[0].GetProperty("alerts")[0].GetProperty("id").GetGuid());
        Assert.Equal("Ok", areas[1].GetProperty("health").GetString());
        Assert.Equal("databases", list.GetProperty("items")[0].GetProperty("area").GetString());
        Assert.Equal(HttpStatusCode.BadRequest, unknown.StatusCode);
    }

    [Theory]
    [InlineData("days=0")]
    [InlineData("days=91")]
    [InlineData("state=sideways")]
    [InlineData("rule=cpu")]
    [InlineData("kind=planet")]
    [InlineData("limit=0")]
    [InlineData("limit=201")]
    [InlineData("order=sideways")]
    [InlineData("cursor=not-a-cursor")]
    [InlineData("day=tomorrow")]
    public async Task List_InvalidQuery_IsAnsweredWithAProblem(string query)
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();

        using var response = await admin.GetAsync(new Uri($"/api/v1/alerts?{query}", UriKind.Relative));

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.False(string.IsNullOrEmpty((await response.Content.ReadFromJsonAsync<Problem>())!.Title));
    }

    [Fact]
    public async Task List_Anonymous_ReturnsUnauthorized()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var anonymous = factory.CreateHttpsClient();

        using var list = await anonymous.GetAsync(new Uri("/api/v1/alerts", UriKind.Relative));
        using var summary = await anonymous.GetAsync(new Uri("/api/v1/alerts/summary", UriKind.Relative));

        Assert.Equal(HttpStatusCode.Unauthorized, list.StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, summary.StatusCode);
    }

    // The most recent 18:00 UTC, which no test outruns: far from midnight in UTC and in Auckland, so no day turns over
    // between working out what a test expects and the server's reading of the clock.
    private static readonly DateTimeOffset _fixedNow = MostRecentEvening(DateTimeOffset.UtcNow);

    private static DateTimeOffset MostRecentEvening(DateTimeOffset now)
    {
        var evening = new DateTimeOffset(now.UtcDateTime.Date.AddHours(18), TimeSpan.Zero);

        return evening <= now ? evening : evening.AddDays(-1);
    }

    private static string Of(DateOnly day) =>
        "/api/v1/alerts?days=7&day=" + day.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);

    // A disk alert on a host named for what the test looks for, opened then and still open.
    private static AlertState Opened(string host, DateTimeOffset openedAt) =>
        new(
            Guid.CreateVersion7(),
            AlertRules.DiskFilling,
            "production",
            AlertSubject.Host(host, "/"),
            AlertSeverity.Warning,
            9.2,
            9.2,
            14,
            TimeSpan.FromDays(1),
            openedAt,
            _fixedNow,
            null);

    // Stores the alerts, then asks the API on a clock fixed at _fixedNow; each answer as its hosts in order.
    private async Task<string[][]> ListedAsync(AlertState[] alerts, params string[] queries)
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);

        // Setup runs once per database, so the first host creates the admin and the clocked one signs in as it.
        (await factory.CreateAdminClientAsync()).Dispose();

        using var clocked = factory.WithWebHostBuilder(builder => builder.ConfigureTestServices(
            services => services.AddSingleton<TimeProvider>(new FixedClock(_fixedNow))));
        var store = clocked.Services.GetRequiredService<AlertStore>();

        foreach (var alert in alerts)
        {
            await store.InsertAsync(alert, CancellationToken.None);
        }

        using var admin = clocked.CreateClient(new WebApplicationFactoryClientOptions
        {
            BaseAddress = new Uri("https://localhost"),
        });
        using var signIn = await admin.PostAsJsonAsync(
            "/api/v1/session",
            new { email = VeyraApiFactory.AdminEmail, password = VeyraApiFactory.AdminPassword });
        signIn.EnsureSuccessStatusCode();

        var lists = new List<string[]>();

        foreach (var query in queries)
        {
            var list = await admin.GetFromJsonAsync<AlertList>(query);
            lists.Add([.. list!.Items.Select(item => item.Block.Name).Order(StringComparer.Ordinal)]);
        }

        return [.. lists];
    }

    // 40 records in the last minute, a quarter of them errors: a critical alert for the error-rate rule.
    private static LogRecord[] Records(string service)
    {
        var now = DateTimeOffset.UtcNow;

        return Enumerable.Range(0, 40)
            .Select(index =>
            {
                var severity = index % 4 == 0 ? LogSeverity.Error : LogSeverity.Information;
                var timestamp = now.AddSeconds(-index);

                return new LogRecord(
                    timestamp,
                    timestamp,
                    severity,
                    severity.ToString(),
                    "ok",
                    service,
                    "production",
                    null,
                    null,
                    new Dictionary<string, string>(),
                    new Dictionary<string, string> { ["service.name"] = service });
            })
            .ToArray();
    }

    private sealed record AlertList(List<Item> Items, string? Next);

    private sealed record CatalogEntry(string Id, string Meaning, List<Step> Steps);

    private sealed record Step(string Text, string? Script);

    private sealed record Item(Guid Id, string Rule, Block Block, string Severity, string Worst, DateTimeOffset? ResolvedAt);

    private sealed record Block(string Kind, string Name, string? Part, string Id);

    private sealed record Summary(
        int Open,
        int OpenCriticals,
        int Total,
        int Criticals,
        int Resolved,
        List<RuleCount> Rules,
        List<Day> Days);

    private sealed record RuleCount(string Rule, int Count);

    private sealed record Day(DateOnly Date, int Count, string? Worst);

    private sealed record Details(Block Block, string? Service, bool LowerIsWorse, Disk? Disk, object? Series);

    private sealed record Disk(string Mountpoint, double? Ratio);

    private sealed record Home(List<HomeAlert> Alerts, List<HomeBlock> Blocks);

    private sealed record HomeAlert(string Kind, string Name, string? Part);

    private sealed record HomeBlock(string Id, string Kind, string Health);

    private sealed record Problem(string Title);

    // A clock that stands still, so a test and the server agree on the day.
    private sealed class FixedClock(DateTimeOffset now) : TimeProvider
    {
        public override DateTimeOffset GetUtcNow() => now;
    }
}
