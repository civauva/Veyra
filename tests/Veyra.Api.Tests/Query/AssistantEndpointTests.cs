using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.Extensions.DependencyInjection;
using Veyra.Alerting.Alerts;
using Veyra.Core.Alerts;
using Veyra.Testing;

namespace Veyra.Api.Tests.Query;

/// <summary>
/// The Assistant's reads (ADR 0070): the limits that apply to a thing, and what belongs with it, kept to the person's
/// rights.
/// </summary>
[Collection(PostgresGroup.Name)]
public class AssistantEndpointTests(PostgresFixture postgres)
{
    private const string _password = "another long secret";
    private const string _server = "microsoft.sql_server sql-01";
    private const string _thing = "database::microsoft.sql_server sql-01";

    [Fact]
    public async Task Limits_OfDatabaseServer_AnswersItsRulesAtTheLevelsInForce()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();

        var limits = await admin.GetFromJsonAsync<JsonElement>(Limits(_thing));
        var backup = Rule(limits, "db-backup-age");
        var volume = Rule(limits, "db-volume-space");

        Assert.Equal((26 * 3600d, 50 * 3600d), (backup.GetProperty("warning").GetDouble(), backup.GetProperty("critical").GetDouble()));
        Assert.Equal(0.85, volume.GetProperty("warning").GetDouble());
        Assert.False(volume.GetProperty("ignored").GetBoolean());
        Assert.False(volume.GetProperty("lowerIsWorse").GetBoolean());
        Assert.DoesNotContain(limits.EnumerateArray(), rule => rule.GetProperty("rule").GetString() == "disk-space");
    }

    [Fact]
    public async Task Limits_RuleIgnoredOnTheThing_SaysItIsIgnored()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        using var made = await admin.PostAsJsonAsync(
            "/api/v1/alerts/ignores",
            new { rule = "db-backup-age", kind = "database", name = _server });
        made.EnsureSuccessStatusCode();

        var limits = await admin.GetFromJsonAsync<JsonElement>(Limits(_thing));

        Assert.True(Rule(limits, "db-backup-age").GetProperty("ignored").GetBoolean());
        Assert.False(Rule(limits, "db-log-backup-age").GetProperty("ignored").GetBoolean());
    }

    [Fact]
    public async Task Limits_OfDatabaseServer_ForTeamSeeingOneEnvironment_AnswersItsRules()
    {
        // A database server's ID names no environment; a team kept to one still sees its servers' levels.
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        using var team = await admin.PostAsJsonAsync(
            "/api/v1/teams",
            new
            {
                name = "Production",
                areas = new Dictionary<string, string> { ["databases"] = "view", ["alerts"] = "view" },
                simpleOnly = false,
                showSqlText = false,
                showLogBodies = false,
                showRequestDetails = false,
                environments = new[] { "production" },
                blocks = (string[]?)null,
            });
        team.EnsureSuccessStatusCode();
        var teamId = (await team.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetGuid();
        using var person = await CreateUserAsync(factory, admin, "Viewer", teamId);

        using var response = await person.GetAsync(new Uri(Limits(_thing), UriKind.Relative));

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
    }

    [Theory]
    [InlineData("")]
    [InlineData("planet::earth")]
    [InlineData("database::")]
    public async Task Limits_NotAThing_IsRejected(string thing)
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();

        using var response = await admin.GetAsync(new Uri(Limits(thing), UriKind.Relative));

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    [Fact]
    public async Task Related_OfServerWithOpenAlert_LinksTheAlertAndSendsItsFix()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        var alert = await OpenBackupAlertAsync(factory);

        var related = await admin.GetFromJsonAsync<JsonElement>(Related(_thing));
        var links = related.GetProperty("related").EnumerateArray().ToList();
        var fix = Assert.Single(related.GetProperty("fixes").EnumerateArray());

        Assert.Contains(links, link => link.GetProperty("href").GetString() == $"/alerts/{alert.Id}");
        Assert.Contains(links, link => link.GetProperty("needs").GetString() == "Admin");
        Assert.All(links, link => Assert.StartsWith("/", link.GetProperty("href").GetString()));
        Assert.InRange(links.Count, 1, 8);
        Assert.Equal(("db-backup-age", "Warning"), (fix.GetProperty("rule").GetString(), fix.GetProperty("severity").GetString()));
        Assert.Equal("orders", fix.GetProperty("part").GetString());
        Assert.True(fix.GetProperty("mayAct").GetBoolean());
        Assert.Equal(JsonValueKind.Null, fix.GetProperty("who").ValueKind);
    }

    [Fact]
    public async Task Related_AsViewer_SendsNoAdminLinksAndSaysWhoMayAct()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        using var viewer = await CreateUserAsync(factory, admin, "Viewer");
        await OpenBackupAlertAsync(factory);

        var related = await viewer.GetFromJsonAsync<JsonElement>(Related(_thing));
        var fix = Assert.Single(related.GetProperty("fixes").EnumerateArray());

        Assert.DoesNotContain(
            related.GetProperty("related").EnumerateArray(),
            link => link.GetProperty("needs").ValueKind != JsonValueKind.Null);
        Assert.False(fix.GetProperty("mayAct").GetBoolean());
        Assert.False(string.IsNullOrWhiteSpace(fix.GetProperty("who").GetString()));
    }

    [Theory]
    [InlineData("")]
    [InlineData("planet::earth")]
    public async Task Related_NotAThing_IsRejected(string thing)
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();

        using var response = await admin.GetAsync(new Uri(Related(thing), UriKind.Relative));

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    private static string Limits(string thing) => $"/api/v1/alerts/limits?thing={Uri.EscapeDataString(thing)}";

    private static string Related(string thing) => $"/api/v1/assistant/related?thing={Uri.EscapeDataString(thing)}";

    private static JsonElement Rule(JsonElement limits, string rule) =>
        limits.EnumerateArray().Single(limit => limit.GetProperty("rule").GetString() == rule);

    private static async Task<AlertState> OpenBackupAlertAsync(VeyraApiFactory factory)
    {
        var now = DateTimeOffset.UtcNow;
        var alert = new AlertState(
            Guid.CreateVersion7(),
            AlertRules.DatabaseBackupAge,
            null,
            AlertSubject.Database(_server, "orders"),
            AlertSeverity.Warning,
            30 * 3600,
            30 * 3600,
            26 * 3600,
            TimeSpan.FromMinutes(5),
            now.AddMinutes(-20),
            now,
            null);
        await factory.Services.GetRequiredService<AlertStore>().InsertAsync(alert, CancellationToken.None);

        return alert;
    }

    private static async Task<HttpClient> CreateUserAsync(
        VeyraApiFactory factory,
        HttpClient admin,
        string role,
        Guid? team = null)
    {
        var email = $"{role.ToLowerInvariant()}@example.com";
        using var created = await admin.PostAsJsonAsync(
            "/api/v1/users",
            new
            {
                email,
                displayName = role,
                role,
                password = _password,
                teams = new[] { team ?? VeyraApiFactory.EveryoneTeam },
            });
        created.EnsureSuccessStatusCode();

        return await factory.CreateSignedInClientAsync(email, _password);
    }
}
