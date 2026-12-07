using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.Extensions.DependencyInjection;
using Veyra.Core.Activity;
using Veyra.Core.Metrics;
using Veyra.Core.Telemetry;
using Veyra.Testing;

namespace Veyra.Api.Tests.Query;

/// <summary>
/// An opened log line explains itself: what its error means and how to fix it, the deadlock it lost, and how often
/// lines like it came (ADR 0062).
/// </summary>
[Collection(PostgresGroup.Name)]
public class LogLineEndpointTests(PostgresFixture postgres)
{
    private const string _password = "a long enough secret";

    private static readonly TelemetryBlock _server = TelemetryBlock.Database("microsoft.sql_server", "VPOWER-SQL");

    [Fact]
    public async Task Line_Anonymous_IsUnauthorized()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var anonymous = factory.CreateHttpsClient();

        using var response = await anonymous.GetAsync(Url(DateTimeOffset.UtcNow, 1));

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }

    [Fact]
    public async Task Line_NoSuchLine_IsNotFound()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();

        using var response = await admin.GetAsync(Url(DateTimeOffset.UtcNow, 424_242));

        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
    }

    [Fact]
    public async Task Line_DeadlockVictim_SaysWhatHappenedHowToFixItAndShowsTheDeadlockItLost()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        var at = DateTimeOffset.UtcNow.AddMinutes(-2);
        await SeedServerAsync(factory, at);
        await WriteAsync(factory, Line(at, Victim(55), "2.3.1"));
        var (id, timestamp) = await OnlyLineAsync(admin);

        var diagnosis = (await JsonAsync(admin, Url(timestamp, id))).GetProperty("diagnosis");

        Assert.Equal("sqlserver-deadlock-victim", diagnosis.GetProperty("id").GetString());
        Assert.Equal(55, diagnosis.GetProperty("session").GetInt32());
        Assert.Contains("Session 55", diagnosis.GetProperty("meaning").GetString(), StringComparison.Ordinal);
        Assert.True(diagnosis.GetProperty("fix").GetArrayLength() >= 2);
        var deadlock = diagnosis.GetProperty("deadlock");
        Assert.Equal("microsoft.sql_server", deadlock.GetProperty("engine").GetString());
        Assert.Equal("VPOWER-SQL", deadlock.GetProperty("server").GetString());
        var processes = deadlock.GetProperty("deadlock").GetProperty("processes").EnumerateArray().ToList();
        var victim = Assert.Single(processes, process => process.GetProperty("victim").GetBoolean());
        Assert.Equal(55, victim.GetProperty("session").GetInt32());
        Assert.Equal(2, deadlock.GetProperty("deadlock").GetProperty("resources").GetArrayLength());
    }

    [Fact]
    public async Task Line_DeadlockOfAnotherSession_IsNotShown()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        var at = DateTimeOffset.UtcNow.AddMinutes(-2);
        await SeedServerAsync(factory, at);
        await WriteAsync(factory, Line(at, Victim(61), "2.3.1"));
        var (id, timestamp) = await OnlyLineAsync(admin);

        var diagnosis = (await JsonAsync(admin, Url(timestamp, id))).GetProperty("diagnosis");

        Assert.Equal(61, diagnosis.GetProperty("session").GetInt32());
        Assert.Equal(JsonValueKind.Null, diagnosis.GetProperty("deadlock").ValueKind);
    }

    [Fact]
    public async Task Line_LinesLikeIt_AreCountedByHourAndDayWithWhenAndInWhichVersionTheyBegan()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        var now = DateTimeOffset.UtcNow;
        var first = now.AddHours(-3);
        await WriteAsync(
            factory,
            Line(first, Victim(51), "2.3.1"),
            Line(now.AddHours(-1), Victim(52), "2.3.1"),
            Line(now.AddMinutes(-1), Victim(53), "2.3.2"),
            Line(now.AddMinutes(-1), "Controlling board data loaded in 12 ms.", "2.3.2"));
        var page = await JsonAsync(admin, "/api/v1/logs?from=" + Uri.EscapeDataString(now.AddHours(-4).ToString("O")));
        var newest = page.GetProperty("items").EnumerateArray()
            .First(item => item.GetProperty("body").GetString()!.Contains("Deadlock", StringComparison.Ordinal));

        var history = (await JsonAsync(
            admin,
            Url(newest.GetProperty("timestamp").GetDateTimeOffset(), newest.GetProperty("id").GetInt64())))
            .GetProperty("history");

        Assert.StartsWith(
            "service:vpower2-api env:production \"",
            history.GetProperty("query").GetString(),
            StringComparison.Ordinal);
        var hours = history.GetProperty("hours").EnumerateArray().ToList();
        Assert.Equal(24, hours.Count);
        Assert.Equal(3, hours.Sum(hour => hour.GetProperty("count").GetInt64()));
        Assert.Equal(1, hours[^1].GetProperty("count").GetInt64());
        var days = history.GetProperty("days").EnumerateArray().ToList();
        Assert.Equal(14, days.Count);
        Assert.Equal(3, days.Sum(day => day.GetProperty("count").GetInt64()));
        Assert.Equal(
            first.ToUnixTimeMilliseconds(),
            history.GetProperty("firstSeen").GetDateTimeOffset().ToUnixTimeMilliseconds());
        Assert.Equal("2.3.1", history.GetProperty("firstVersion").GetString());
        Assert.Equal("2.3.2", history.GetProperty("version").GetString());
    }

    [Fact]
    public async Task Line_PersonWhoseTeamsHideBodies_GetsNeitherTheDiagnosisNorTheHistory()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        var at = DateTimeOffset.UtcNow.AddMinutes(-2);
        await WriteAsync(factory, Line(at, Victim(55), "2.3.1"));
        var (id, timestamp) = await OnlyLineAsync(admin);
        using var member = await HiddenBodiesPersonAsync(factory, admin);

        var insight = await JsonAsync(member, Url(timestamp, id));

        Assert.Equal(JsonValueKind.Null, insight.GetProperty("diagnosis").ValueKind);
        Assert.Equal(JsonValueKind.Null, insight.GetProperty("history").ValueKind);
    }

    private static string Url(DateTimeOffset at, long id) =>
        $"/api/v1/logs/line?at={Uri.EscapeDataString(at.ToString("O"))}&id={id}";

    // The message SQL Server's client writes, in German as the user's servers write it, with the session it names.
    private static string Victim(int session) =>
        $"Controlling board data failed (Uid: 6804be4d-91bd-449e-9075-66430fe5db2a). Error: "
        + $"ControllingBoardImportJobStep FAILED: SqlException: Die Transaktion (Prozess-ID {session}) befand sich "
        + "auf Sperre Ressourcen aufgrund eines anderen Prozesses in einer Deadlocksituation und wurde als "
        + "Deadlockopfer ausgewählt. Führen Sie die Transaktion erneut aus.";

    private static LogRecord Line(DateTimeOffset at, string body, string version) => new(
        at,
        at,
        LogSeverity.Error,
        "Error",
        body,
        "vpower2-api",
        "production",
        null,
        null,
        new Dictionary<string, string> { ["exception.type"] = "Microsoft.Data.SqlClient.SqlException" },
        new Dictionary<string, string>
        {
            ["service.name"] = "vpower2-api",
            ["service.version"] = version,
            ["host.name"] = "app-01",
        },
        HostName: "app-01");

    private static async Task WriteAsync(VeyraApiFactory factory, params LogRecord[] lines) =>
        await factory.Services.GetRequiredService<ILogWriter>().WriteAsync(lines, CancellationToken.None);

    private static async Task<(long Id, DateTimeOffset Timestamp)> OnlyLineAsync(HttpClient admin)
    {
        var item = Assert.Single((await JsonAsync(admin, "/api/v1/logs")).GetProperty("items").EnumerateArray());

        return (item.GetProperty("id").GetInt64(), item.GetProperty("timestamp").GetDateTimeOffset());
    }

    private static async Task<JsonElement> JsonAsync(HttpClient client, string url)
    {
        using var response = await client.GetAsync(new Uri(url, UriKind.Relative));
        Assert.True(response.IsSuccessStatusCode, $"{url} answered {response.StatusCode}.");

        return JsonDocument.Parse(await response.Content.ReadAsStringAsync()).RootElement.Clone();
    }

    // A SQL Server in the line's environment, with a figure so it is known, and the deadlock it recorded a second
    // after the line: session 55 of the API lost to session 72 of the worker over two keys.
    private static async Task SeedServerAsync(VeyraApiFactory factory, DateTimeOffset at)
    {
        await factory.Services.GetRequiredService<IMetricWriter>().WriteAsync(
            [
                new MetricPoint(
                    "sqlserver.database.size",
                    MetricKind.Gauge,
                    "By",
                    string.Empty,
                    MetricTemporality.Unspecified,
                    false,
                    null,
                    "production",
                    "db-host",
                    new Dictionary<string, string>
                    {
                        ["db.system.name"] = _server.Engine!,
                        ["server.address"] = _server.Server!,
                    },
                    new Dictionary<string, string> { ["database_name"] = "VPower" },
                    at.AddMinutes(-1),
                    null,
                    1e9,
                    null,
                    _server),
            ],
            CancellationToken.None);
        await factory.Services.GetRequiredService<IDatabaseActivityWriter>().WriteAsync(
            [
                new ActivityRecord(
                    _server.Name,
                    "production",
                    at.AddSeconds(1),
                    "sqlserver.deadlock",
                    "d1",
                    new Dictionary<string, string>(),
                    """
                    <deadlock>
                      <victim-list><victimProcess id="p55" /></victim-list>
                      <process-list>
                        <process id="p55" spid="55" clientapp="vpower2-api" hostname="app-01" loginname="vpower"
                                 currentdbname="VPower" lockMode="U" waitresource="KEY: 7:1 (aa)">
                          <inputbuf>UPDATE BoardImport SET State = 2 WHERE Id = @id</inputbuf>
                        </process>
                        <process id="p72" spid="72" clientapp="VPower2.Worker" hostname="app-02" loginname="vpower"
                                 currentdbname="VPower" lockMode="X" waitresource="KEY: 7:2 (bb)">
                          <inputbuf>UPDATE Board SET Total = @total WHERE Id = @id</inputbuf>
                        </process>
                      </process-list>
                      <resource-list>
                        <keylock objectname="VPower.dbo.Board" indexname="PK_Board" mode="X">
                          <owner-list><owner id="p55" mode="X" /></owner-list>
                          <waiter-list><waiter id="p72" mode="U" requestType="wait" /></waiter-list>
                        </keylock>
                        <keylock objectname="VPower.dbo.BoardImport" indexname="PK_BoardImport" mode="X">
                          <owner-list><owner id="p72" mode="X" /></owner-list>
                          <waiter-list><waiter id="p55" mode="U" requestType="wait" /></waiter-list>
                        </keylock>
                      </resource-list>
                    </deadlock>
                    """),
            ],
            CancellationToken.None);
    }

    // A person whose only team sees everything but log message bodies.
    private static async Task<HttpClient> HiddenBodiesPersonAsync(VeyraApiFactory factory, HttpClient admin)
    {
        using var team = await admin.PostAsJsonAsync(
            "/api/v1/teams",
            new
            {
                name = "No bodies",
                areas = new Dictionary<string, string> { ["logs"] = "view", ["databases"] = "view" },
                simpleOnly = false,
                showSqlText = true,
                showLogBodies = false,
                showRequestDetails = true,
                environments = (string[]?)null,
                blocks = (string[]?)null,
            });
        team.EnsureSuccessStatusCode();
        var teamId = (await team.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetString()!;

        using var user = await admin.PostAsJsonAsync(
            "/api/v1/users",
            new
            {
                email = "sanja@example.com",
                displayName = "Sanja",
                role = "Viewer",
                password = _password,
                teams = new[] { teamId },
            });
        user.EnsureSuccessStatusCode();

        return await factory.CreateSignedInClientAsync("sanja@example.com", _password);
    }
}
