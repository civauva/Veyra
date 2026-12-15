using System.Globalization;
using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.Extensions.DependencyInjection;
using Veyra.Alerting.Alerts;
using Veyra.Alerting.Issues;
using Veyra.Alerting.NPlusOne;
using Veyra.Core.Activity;
using Veyra.Core.Alerts;
using Veyra.Core.Metrics;
using Veyra.Core.Telemetry;
using Veyra.Core.Traces;
using Veyra.Testing;

namespace Veyra.Api.Tests.Access;

/// <summary>
/// A person whose teams hide SQL text, log message bodies, and request details gets "hidden for your teams" in their
/// place in every answer, the export, and the live stream, and cannot search through them (VEY-134, ADR 0047).
/// </summary>
[Collection(PostgresGroup.Name)]
public class SensitiveDataEndpointTests(PostgresFixture postgres)
{
    private const string _password = "a long enough secret";

    private const string _hidden = "hidden for your teams";

    // What each kind holds in the seeded telemetry: a person who may not see a kind never gets these words.
    private const string _body = "SECRET-BODY";

    private const string _detail = "SECRET-DETAIL";

    private const string _sql = "secret-sql";

    private const string _server = "/api/v1/metrics/databases/microsoft.sql_server/SQL-01";

    private const string _plan = "0xPLAN01";

    private const string _trace = "abababababababababababababababab";

    private static readonly TelemetryBlock _block = TelemetryBlock.Database("microsoft.sql_server", "SQL-01");

    private static readonly TimeSpan _wait = TimeSpan.FromSeconds(10);

    [Fact]
    public async Task Answers_PersonWhoseTeamsHideEveryKind_HoldTheMarkerAndNeverTheValues()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        await SeedAsync(factory);
        var hidden = await TeamAsync(admin, "Hidden", sql: false, bodies: false, details: false);
        using var member = await PersonAsync(factory, admin, "sanja@example.com", hidden);
        var alert = await FirstIdAsync(admin, "/api/v1/alerts");
        var incident = await FirstIdAsync(admin, "/api/v1/incidents?state=all");
        var job = await FirstIdAsync(admin, "/api/v1/jobs?range=24h");
        var issue = await FirstIdAsync(admin, "/api/v1/issues");

        string[] urls =
        [
            "/api/v1/logs",
            "/api/v1/issues",
            $"/api/v1/issues/{issue}",
            $"/api/v1/traces/{_trace}",
            "/api/v1/traces",
            "/api/v1/traces/routes?service=checkout",
            $"/api/v1/alerts/{alert}",
            $"/api/v1/alerts/{alert}/context",
            $"/api/v1/incidents/{incident}/context",
            $"/api/v1/jobs/{job}?range=24h",
            "/api/v1/findings/n-plus-one?service=checkout&environment=production",
            $"{_server}?range=1h",
            $"{_server}/queries?range=1h",
            $"{_server}/queries/0xQ1?range=1h",
            $"{_server}/live",
            $"{_server}/blocking?range=1h",
            $"{_server}/waits/statements?range=1h",
            $"{_server}/overview?range=1h",
            $"{_server}/jobs",
            $"{_server}/events?range=1h",
        ];

        foreach (var url in urls)
        {
            // An Admin gets the values there, so their absence for the person is the masking, not an empty answer.
            var whole = await TextAsync(admin, url);
            Assert.True(
                new[] { _body, _detail, _sql }.Any(secret => whole.Contains(secret, StringComparison.Ordinal)),
                $"{url} holds nothing to hide.");

            var text = await TextAsync(member, url);

            Assert.False(text.Contains(_body, StringComparison.Ordinal), $"{url} holds a message body.");
            Assert.False(text.Contains(_detail, StringComparison.Ordinal), $"{url} holds a request detail.");
            Assert.False(text.Contains(_sql, StringComparison.Ordinal), $"{url} holds SQL text.");
        }

        // The marker stands where each value was, so the app can say it is hidden.
        string[] marked =
        [
            "/api/v1/logs",
            "/api/v1/issues",
            $"/api/v1/issues/{issue}",
            $"/api/v1/traces/{_trace}",
            "/api/v1/traces/routes?service=checkout",
            $"/api/v1/alerts/{alert}",
            $"/api/v1/incidents/{incident}/context",
            $"/api/v1/jobs/{job}?range=24h",
            "/api/v1/findings/n-plus-one?service=checkout&environment=production",
            $"{_server}/queries?range=1h",
            $"{_server}/queries/0xQ1?range=1h",
            $"{_server}/live",
            $"{_server}/blocking?range=1h",
            $"{_server}/waits/statements?range=1h",
            $"{_server}/overview?range=1h",
            $"{_server}/jobs",
            $"{_server}/events?range=1h",
        ];

        foreach (var url in marked)
        {
            Assert.True(
                (await TextAsync(member, url)).Contains(_hidden, StringComparison.Ordinal),
                $"{url} has no marker.");
        }
    }

    [Fact]
    public async Task Logs_PersonWhoseTeamsHideBodiesAndDetails_GetTheMarkerTheIdentityKeysAndTheFlag()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        await SeedAsync(factory);
        var hidden = await TeamAsync(admin, "Hidden", sql: false, bodies: false, details: false);
        using var member = await PersonAsync(factory, admin, "sanja@example.com", hidden);

        var entry = (await JsonAsync(member, "/api/v1/logs?service=checkout")).GetProperty("items")[0];

        Assert.Equal(_hidden, entry.GetProperty("body").GetString());
        Assert.True(entry.GetProperty("attributesHidden").GetBoolean());
        Assert.Equal(
            ["exception.type", "http.route"],
            entry.GetProperty("attributes").EnumerateObject().Select(one => one.Name).Order(StringComparer.Ordinal));
        Assert.Equal(
            ["host.name", "service.name"],
            entry.GetProperty("resourceAttributes").EnumerateObject().Select(one => one.Name)
                .Order(StringComparer.Ordinal));

        var span = (await JsonAsync(member, $"/api/v1/traces/{_trace}")).GetProperty("spans")
            .EnumerateArray()
            .Single(one => one.GetProperty("spanId").GetString() == "0000000000000002");
        Assert.Equal("mssql query", span.GetProperty("name").GetString());
        Assert.Equal(_hidden, span.GetProperty("statusMessage").GetString());
        Assert.True(span.GetProperty("attributesHidden").GetBoolean());
        Assert.Equal(
            ["db.system.name"],
            span.GetProperty("attributes").EnumerateObject().Select(one => one.Name));

        foreach (var format in new[] { "ndjson", "csv" })
        {
            var file = await TextAsync(member, $"/api/v1/logs/export?format={format}");

            Assert.Contains(_hidden, file, StringComparison.Ordinal);
            Assert.DoesNotContain(_body, file, StringComparison.Ordinal);
            Assert.DoesNotContain(_detail, file, StringComparison.Ordinal);
        }
    }

    [Fact]
    public async Task LogStream_PersonWhoseTeamsHideBodiesAndDetails_IsSentTheMarker()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        var hidden = await TeamAsync(admin, "Hidden", sql: false, bodies: false, details: false);
        using var member = await PersonAsync(factory, admin, "sanja@example.com", hidden);
        var live = factory.Services.GetRequiredService<ILiveTelemetry>();

        using var response = await member.GetAsync(
            new Uri("/api/v1/logs/stream", UriKind.Relative),
            HttpCompletionOption.ResponseHeadersRead);
        response.EnsureSuccessStatusCode();
        using var reader = new StreamReader(await response.Content.ReadAsStreamAsync());
        using var opening = new CancellationTokenSource(_wait);
        Assert.Equal(": open", await reader.ReadLineAsync(opening.Token));

        live.LogsWritten([Log(DateTimeOffset.UtcNow)]);

        var record = await NextRecordAsync(reader);
        Assert.Equal(_hidden, record.GetProperty("body").GetString());
        Assert.DoesNotContain(_detail, record.GetRawText(), StringComparison.Ordinal);
        Assert.True(record.GetProperty("attributesHidden").GetBoolean());
    }

    [Theory]
    [InlineData("/api/v1/logs?text=declined", "bodies")]
    [InlineData("/api/v1/logs?q=declined", "bodies")]
    [InlineData("/api/v1/logs?q=%22card%20declined%22", "bodies")]
    [InlineData("/api/v1/logs/summary?text=declined", "bodies")]
    [InlineData("/api/v1/logs/export?q=service:checkout%20declined", "bodies")]
    [InlineData("/api/v1/logs/stream?q=declined", "bodies")]
    [InlineData("/api/v1/logs?q=stack:Pay", "details")]
    [InlineData("/api/v1/logs?attribute=user.id:42", "details")]
    [InlineData("/api/v1/logs?q=user.id:42", "details")]
    [InlineData("/api/v1/traces?attribute=user.id:42", "details")]
    [InlineData("/api/v1/logs?attribute=db.query.text:SELECT", "sql")]
    [InlineData("/api/v1/traces?attribute=db.statement:SELECT", "sql")]
    [InlineData("/api/v1/logs/groups?q=%7C%20count%20by%20db.query.text", "sql")]
    [InlineData("/api/v1/logs/groups?q=%7C%20p95%20of%20user.id", "details")]
    [InlineData("/api/v1/metrics/chart?name=sqlserver.statement.executions&split=query_text", "sql")]
    public async Task Search_ThroughWhatTheTeamsHide_IsRefused(string url, string kind)
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        var hidden = await TeamAsync(admin, "Hidden", sql: false, bodies: false, details: false);
        using var member = await PersonAsync(factory, admin, "sanja@example.com", hidden);

        using var response = await member.GetAsync(new Uri(url, UriKind.Relative));

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Equal(
            kind switch
            {
                "bodies" => "Your teams hide log message bodies, so searching their text is off.",
                "sql" => "Your teams hide SQL statement text, so filtering by it is off.",
                _ => "Your teams hide request details, so filtering by them is off.",
            },
            (await response.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("title").GetString());
    }

    [Fact]
    public async Task Search_ByIdentityKeysAndWithoutWords_StillWorks()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        await SeedAsync(factory);
        var hidden = await TeamAsync(admin, "Hidden", sql: false, bodies: false, details: false);
        using var member = await PersonAsync(factory, admin, "sanja@example.com", hidden);

        Assert.Single((await JsonAsync(member, "/api/v1/logs?attribute=http.route:/orders")).GetProperty("items")
            .EnumerateArray());
        Assert.Single((await JsonAsync(member, "/api/v1/logs?q=service:checkout%20level>=error"))
            .GetProperty("items").EnumerateArray());
        Assert.Single((await JsonAsync(member, "/api/v1/traces?attribute=http.route:/orders")).GetProperty("items")
            .EnumerateArray());

        // The search across signals leaves the count of records out rather than refusing the whole search.
        var search = await JsonAsync(member, "/api/v1/search?q=declined");
        Assert.Equal(JsonValueKind.Null, search.GetProperty("logs").GetProperty("count").ValueKind);
        Assert.Equal(
            JsonValueKind.Number,
            (await JsonAsync(admin, "/api/v1/search?q=declined")).GetProperty("logs").GetProperty("count").ValueKind);
    }

    [Fact]
    public async Task Plan_PersonWhoseTeamsHideSqlText_IsNotFoundAndAnAdminGetsIt()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        await SeedAsync(factory);
        var hidden = await TeamAsync(admin, "Hidden", sql: false, bodies: true, details: true);
        using var member = await PersonAsync(factory, admin, "sanja@example.com", hidden);

        using var refused = await member.GetAsync(new Uri($"{_server}/plans/{_plan}", UriKind.Relative));
        using var given = await admin.GetAsync(new Uri($"{_server}/plans/{_plan}", UriKind.Relative));

        Assert.Equal(HttpStatusCode.NotFound, refused.StatusCode);
        Assert.Equal(HttpStatusCode.OK, given.StatusCode);
    }

    [Fact]
    public async Task Code_PersonWhoseTeamsHideRequestDetails_IsNotFoundBeforeAnyRead()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        var hidden = await TeamAsync(admin, "Hidden", sql: true, bodies: true, details: false);
        using var member = await PersonAsync(factory, admin, "sanja@example.com", hidden);
        const string url = "/api/v1/code?service=checkout&file=src/Pay.cs&line=12";

        // A stack frame is a request detail, so its code is too (VEY-245): the person is told nothing about the source.
        using var adminAnswer = await admin.GetAsync(new Uri(url, UriKind.Relative));
        using var memberAnswer = await member.GetAsync(new Uri(url, UriKind.Relative));
        var adminProblem = await adminAnswer.Content.ReadFromJsonAsync<JsonElement>();
        var memberProblem = await memberAnswer.Content.ReadFromJsonAsync<JsonElement>();

        Assert.Equal("NoSource", adminProblem.GetProperty("outcome").GetString());
        Assert.Equal(HttpStatusCode.NotFound, memberAnswer.StatusCode);
        Assert.False(memberProblem.TryGetProperty("outcome", out _));
    }

    [Fact]
    public async Task Answers_Admin_HoldEveryValueAsBefore()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        await SeedAsync(factory);

        var entry = (await JsonAsync(admin, "/api/v1/logs?service=checkout")).GetProperty("items")[0];
        Assert.StartsWith(_body, entry.GetProperty("body").GetString(), StringComparison.Ordinal);
        Assert.False(entry.GetProperty("attributesHidden").GetBoolean());
        Assert.Equal(_detail, entry.GetProperty("attributes").GetProperty("user.id").GetString());
        Assert.Contains(_sql, await TextAsync(admin, $"{_server}/queries?range=1h"), StringComparison.Ordinal);
        Assert.Contains(_sql, await TextAsync(admin, $"/api/v1/traces/{_trace}"), StringComparison.Ordinal);
        Assert.DoesNotContain(_hidden, await TextAsync(admin, $"/api/v1/traces/{_trace}"), StringComparison.Ordinal);
        Assert.Single((await JsonAsync(admin, "/api/v1/logs?text=declined")).GetProperty("items").EnumerateArray());
    }

    [Fact]
    public async Task Answers_PersonInASecondTeamThatShowsSqlText_SeeTheStatementsButNotTheBodies()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        await SeedAsync(factory);
        var hidden = await TeamAsync(admin, "Hidden", sql: false, bodies: false, details: false);
        var statements = await TeamAsync(admin, "Statements", sql: true, bodies: false, details: false);
        using var member = await PersonAsync(factory, admin, "sanja@example.com", hidden, statements);

        Assert.Contains(_sql, await TextAsync(member, $"{_server}/queries?range=1h"), StringComparison.Ordinal);
        Assert.Contains(_sql, await TextAsync(member, $"{_server}/live"), StringComparison.Ordinal);
        Assert.DoesNotContain(_body, await TextAsync(member, "/api/v1/logs"), StringComparison.Ordinal);

        using var plan = await member.GetAsync(new Uri($"{_server}/plans/{_plan}", UriKind.Relative));
        Assert.Equal(HttpStatusCode.OK, plan.StatusCode);
    }

    [Fact]
    public async Task Suggestions_PersonWhoseTeamsHideRequestDetails_NameOnlyIdentityKeys()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        var now = DateTimeOffset.UtcNow;
        var record = new LogRecord(
            now.AddMinutes(-1),
            now.AddMinutes(-1),
            LogSeverity.Information,
            "Information",
            "work done",
            "payments",
            "production",
            null,
            null,
            new Dictionary<string, string> { ["host.name"] = "web-1", ["card.last4"] = _detail },
            new Dictionary<string, string>());
        await factory.Services.GetRequiredService<ILogWriter>().WriteAsync([record], CancellationToken.None);
        var hidden = await TeamAsync(admin, "Hidden", sql: true, bodies: true, details: false);
        using var member = await PersonAsync(factory, admin, "sanja@example.com", hidden);

        var names = await TextAsync(member, "/api/v1/logs/suggestions");
        var values = await TextAsync(member, "/api/v1/logs/suggestions?property=card.last4");
        var seen = await TextAsync(admin, "/api/v1/logs/suggestions?property=card.last4");

        Assert.Contains("host.name", names, StringComparison.Ordinal);
        Assert.DoesNotContain("card.last4", names, StringComparison.Ordinal);
        Assert.DoesNotContain(_detail, values, StringComparison.Ordinal);
        Assert.Contains(_detail, seen, StringComparison.Ordinal);
    }

    // A team with every monitoring area, every environment and block, and the three switches as given.
    private static async Task<string> TeamAsync(HttpClient admin, string name, bool sql, bool bodies, bool details)
    {
        using var team = await admin.PostAsJsonAsync(
            "/api/v1/teams",
            new
            {
                name,
                areas = new Dictionary<string, string>
                {
                    ["overview"] = "view",
                    ["logs"] = "view",
                    ["traces"] = "view",
                    ["metrics"] = "view",
                    ["databases"] = "view",
                    ["jobs"] = "view",
                    ["alerts"] = "view",
                    ["issues"] = "view",
                },
                simpleOnly = false,
                showSqlText = sql,
                showLogBodies = bodies,
                showRequestDetails = details,
                environments = (string[]?)null,
                blocks = (string[]?)null,
            });
        team.EnsureSuccessStatusCode();

        return (await team.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetString()!;
    }

    // A person in these teams, signed in.
    private static async Task<HttpClient> PersonAsync(
        VeyraApiFactory factory,
        HttpClient admin,
        string email,
        params string[] teams)
    {
        using var user = await admin.PostAsJsonAsync(
            "/api/v1/users",
            new { email, displayName = "Sanja", role = "Viewer", password = _password, teams });
        user.EnsureSuccessStatusCode();

        return await factory.CreateSignedInClientAsync(email, _password);
    }

    private static async Task<string> TextAsync(HttpClient client, string url)
    {
        using var response = await client.GetAsync(new Uri(url, UriKind.Relative));
        Assert.True(response.IsSuccessStatusCode, $"{url} answered {response.StatusCode}.");

        return await response.Content.ReadAsStringAsync();
    }

    private static async Task<JsonElement> JsonAsync(HttpClient client, string url) =>
        JsonDocument.Parse(await TextAsync(client, url)).RootElement.Clone();

    private static async Task<string> FirstIdAsync(HttpClient admin, string url) =>
        (await JsonAsync(admin, url)).GetProperty("items")[0].GetProperty("id").ToString();

    private static async Task<JsonElement> NextRecordAsync(StreamReader reader)
    {
        using var timeout = new CancellationTokenSource(_wait);
        string? name = null;

        while (await reader.ReadLineAsync(timeout.Token) is { } line)
        {
            if (line.StartsWith("event: ", StringComparison.Ordinal))
            {
                name = line["event: ".Length..];
            }
            else if (name == "record" && line.StartsWith("data: ", StringComparison.Ordinal))
            {
                return JsonDocument.Parse(line["data: ".Length..]).RootElement.Clone();
            }
        }

        throw new Xunit.Sdk.XunitException("The stream ended.");
    }

    // A service's error record, a failing trace with a statement and an N+1, an open alert on it, an N+1 finding, and
    // a SQL Server with a statement, its plan, a blocking chain, an error event, and a failed SQL Agent job.
    private static async Task SeedAsync(VeyraApiFactory factory)
    {
        var now = DateTimeOffset.UtcNow;

        await factory.Services.GetRequiredService<ILogWriter>().WriteAsync(
            [Log(now.AddMinutes(-2))],
            CancellationToken.None);
        await factory.Services.GetRequiredService<IssueTracker>().RunAsync(CancellationToken.None);
        await factory.Services.GetRequiredService<ISpanWriter>().WriteAsync(
            Spans(now.AddMinutes(-2)),
            CancellationToken.None);
        await factory.Services.GetRequiredService<AlertStore>().InsertAsync(
            new AlertState(
                Guid.CreateVersion7(),
                AlertRules.ErrorRate,
                "production",
                AlertSubject.Service("checkout"),
                AlertSeverity.Critical,
                0.75,
                0.75,
                0.05,
                TimeSpan.FromMinutes(5),
                now.AddMinutes(-10),
                now.AddMinutes(-10),
                null),
            CancellationToken.None);
        await factory.Services.GetRequiredService<NPlusOneFindingStore>().RecordAsync(
            "production",
            "checkout",
            [
                new RouteCall(
                    "/orders",
                    "GET",
                    RouteCallKind.Database,
                    $"SELECT Line FROM Lines WHERE Code = '{_sql}'",
                    1,
                    1,
                    12,
                    12,
                    TimeSpan.FromMilliseconds(120),
                    TimeSpan.FromMilliseconds(10)),
            ],
            now.AddMinutes(-5),
            CancellationToken.None);
        await factory.Services.GetRequiredService<IMetricWriter>().WriteAsync(
            [.. Statement(now), Running(now), Size(now)],
            CancellationToken.None);
        await factory.Services.GetRequiredService<IDatabaseActivityWriter>().WriteAsync(
            [
                new ServerSample(_block.Name, "production", now.AddSeconds(-5), 65_536, 61_440, 0),
                Session(now.AddSeconds(-5), 51, 0, true),
                Session(now.AddSeconds(-5), 52, 51, false),
                Record(now.AddMinutes(-5), "sqlserver.plan", _plan, [], $"<ShowPlanXML>{_sql}</ShowPlanXML>"),
                Record(
                    now.AddMinutes(-5),
                    "sqlserver.event",
                    "e1",
                    [("event_name", "error_reported"), ("error_number", "50000"), ("severity", "16")],
                    $"Error in UPDATE Orders SET Note = '{_sql}'"),
                Record(
                    now.AddMinutes(-10),
                    "sqlserver.job",
                    "j1",
                    [("job_name", "Nightly import"), ("step_id", "0"), ("run_status", "0"), ("duration", "30")],
                    $"The step ran DELETE FROM Orders WHERE Code = '{_sql}' and failed."),
            ],
            CancellationToken.None);
    }

    private static LogRecord Log(DateTimeOffset at) => new(
        at,
        at,
        LogSeverity.Error,
        "Error",
        $"{_body}: card declined for anna@example.com",
        "checkout",
        "production",
        null,
        null,
        new Dictionary<string, string>
        {
            ["http.route"] = "/orders",
            ["user.id"] = _detail,
            ["exception.type"] = "System.InvalidOperationException",
            ["exception.stacktrace"] = $"{_detail} at Pay()",
        },
        new Dictionary<string, string> { ["service.name"] = "checkout", ["host.name"] = "web-01" },
        HostName: "web-01");

    // A failed request whose statement span names the statement and failed with an exception, and ten runs of another
    // statement under it: an N+1.
    private static Span[] Spans(DateTimeOffset at)
    {
        var request = Span("0000000000000001", null, "GET /orders", at) with
        {
            Kind = SpanKind.Server,
            Status = SpanStatus.Error,
            StatusMessage = $"{_body} payment failed",
            Attributes = new Dictionary<string, string>
            {
                ["http.route"] = "/orders",
                ["http.request.method"] = "GET",
                ["url.full"] = $"https://shop.example.com/orders?user={_detail}",
            },
        };
        var statement = $"SELECT Total FROM Orders WHERE Email = '{_sql}'";
        var failing = Span("0000000000000002", request.SpanId, statement, at) with
        {
            Kind = SpanKind.Client,
            Status = SpanStatus.Error,
            StatusMessage = $"{_body} timed out",
            Attributes = new Dictionary<string, string>
            {
                ["db.system.name"] = "mssql",
                ["db.query.text"] = statement,
                ["user.id"] = _detail,
            },
            Events =
            [
                new SpanEvent(
                    at,
                    "exception",
                    new Dictionary<string, string>
                    {
                        ["exception.type"] = "System.TimeoutException",
                        ["exception.message"] = $"{_body} timed out",
                        ["exception.stacktrace"] = $"{_detail} at Read()",
                    }),
            ],
        };
        var repeated = Enumerable.Range(0, 10).Select(index => Span(
            (100 + index).ToString("x16", CultureInfo.InvariantCulture),
            request.SpanId,
            $"SELECT Line FROM Lines WHERE Code = '{_sql}'",
            at.AddMilliseconds(index)) with
        {
            Kind = SpanKind.Client,
            Attributes = new Dictionary<string, string>
            {
                ["db.system.name"] = "mssql",
                ["db.query.text"] = $"SELECT Line FROM Lines WHERE Code = '{_sql}'",
            },
        });

        return [request, failing, .. repeated];
    }

    private static Span Span(string id, string? parent, string name, DateTimeOffset at) => new(
        _trace,
        id,
        parent,
        name,
        SpanKind.Internal,
        at,
        TimeSpan.FromMilliseconds(20),
        SpanStatus.Ok,
        null,
        "checkout",
        "production",
        "web-01",
        new Dictionary<string, string>(),
        new Dictionary<string, string> { ["service.name"] = "checkout", ["host.name"] = "web-01" },
        [],
        [],
        SpanDropped.None);

    // Two minutes of one statement, as the agent sends its figures, with its text and plan.
    private static IEnumerable<MetricPoint> Statement(DateTimeOffset now) =>
        from name in new[]
        {
            "sqlserver.statement.elapsed",
            "sqlserver.statement.cpu",
            "sqlserver.statement.executions",
            "sqlserver.statement.logical_reads",
        }
        from minute in new[] { 3, 2 }
        select new MetricPoint(
            name,
            MetricKind.Gauge,
            "1",
            string.Empty,
            MetricTemporality.Unspecified,
            false,
            null,
            "production",
            "db-host",
            new Dictionary<string, string> { ["db.system.name"] = _block.Engine!, ["server.address"] = _block.Server! },
            new Dictionary<string, string>
            {
                ["query_hash"] = "0xQ1",
                ["database_name"] = "Shop",
                ["query_text"] = $"UPDATE Orders SET Paid = 1 WHERE Code = '{_sql}'",
                ["agent"] = "false",
                ["plan_hash"] = _plan,
            },
            now.AddMinutes(-minute),
            null,
            5,
            null,
            _block);

    // A database's size, so the server has a metrics screen.
    private static MetricPoint Size(DateTimeOffset now) => new(
        "sqlserver.database.size",
        MetricKind.Gauge,
        "By",
        string.Empty,
        MetricTemporality.Unspecified,
        false,
        null,
        "production",
        "db-host",
        new Dictionary<string, string> { ["db.system.name"] = _block.Engine!, ["server.address"] = _block.Server! },
        new Dictionary<string, string> { ["database_name"] = "Shop" },
        now.AddMinutes(-1),
        null,
        1e9,
        null,
        _block);

    // A SQL Agent job the agent says runs now, so the server's Jobs tab lists it.
    private static MetricPoint Running(DateTimeOffset now) => new(
        "sqlserver.agent.job.running",
        MetricKind.Gauge,
        "s",
        string.Empty,
        MetricTemporality.Unspecified,
        false,
        null,
        "production",
        "db-host",
        new Dictionary<string, string> { ["db.system.name"] = _block.Engine!, ["server.address"] = _block.Server! },
        new Dictionary<string, string> { ["job_name"] = "Nightly import" },
        now.AddMinutes(-1),
        null,
        -1,
        null,
        _block);

    // A session of the live read: the head of a blocking chain, or one waiting behind it, each running its statement.
    private static SessionSample Session(DateTimeOffset at, int id, int blockedBy, bool blocking) => new(
        _block.Name,
        "production",
        at,
        id,
        blockedBy > 0 ? "suspended" : "running",
        "running",
        "UPDATE",
        "Shop",
        "ShopApi",
        "web-01",
        "shop",
        blockedBy,
        blockedBy > 0 ? "LCK_M_X" : string.Empty,
        blockedBy > 0 ? 40_000 : 0,
        string.Empty,
        45_000,
        1_000,
        10,
        1,
        0,
        0,
        0,
        false,
        45_000,
        1,
        1,
        2,
        0,
        0,
        "0xQ1",
        _plan,
        0,
        600,
        $"UPDATE Orders SET Paid = 1 WHERE Code = '{_sql}'",
        true,
        blocking);

    private static ActivityRecord Record(
        DateTimeOffset at,
        string kind,
        string key,
        (string Key, string Value)[] attributes,
        string body) => new(
        _block.Name,
        "production",
        at,
        kind,
        key,
        attributes.ToDictionary(one => one.Key, one => one.Value),
        body);
}
