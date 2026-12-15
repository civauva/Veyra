using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Veyra.Testing;

namespace Veyra.Api.Tests.Alerting;

/// <summary>
/// Alert rules on your own log queries (ADR 0060 section 5): saved, listed, changed, and deleted through the API,
/// checked field by field, audited, and kept from Viewers.
/// </summary>
[Collection(PostgresGroup.Name)]
public class LogRuleEndpointTests(PostgresFixture postgres)
{
    private const string _password = "another long secret";

    private const string _rules = "/api/v1/alerts/log-rules";

    [Fact]
    public async Task Create_ValidRule_ListsItWithItsAlertsRuleNameAndAuditsIt()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();

        using var made = await admin.PostAsJsonAsync(_rules, Rule());
        var rule = await made.Content.ReadFromJsonAsync<JsonElement>();
        var id = rule.GetProperty("id").GetGuid();
        var listed = await admin.GetFromJsonAsync<JsonElement>(_rules);
        var one = await admin.GetFromJsonAsync<JsonElement>($"{_rules}/{id}");
        var audit = await WaitForAuditAsync(admin, "veyra.alerts.log_rule.created");

        Assert.Equal(HttpStatusCode.Created, made.StatusCode);
        Assert.Equal(
            ($"log:{id}", "Billing charges failing", "service", "billing", 5, "above", 5L, "critical", 1),
            (
                rule.GetProperty("rule").GetString(),
                rule.GetProperty("name").GetString(),
                rule.GetProperty("subjectKind").GetString(),
                rule.GetProperty("subjectName").GetString(),
                rule.GetProperty("windowMinutes").GetInt32(),
                rule.GetProperty("comparison").GetString(),
                rule.GetProperty("threshold").GetInt64(),
                rule.GetProperty("severity").GetString(),
                rule.GetProperty("version").GetInt32()));
        Assert.Equal(JsonValueKind.Null, rule.GetProperty("broken").ValueKind);
        Assert.Equal(id, Assert.Single(listed.GetProperty("rules").EnumerateArray()).GetProperty("id").GetGuid());
        Assert.Equal(200, listed.GetProperty("limit").GetInt32());
        Assert.Equal("Billing charges failing", one.GetProperty("name").GetString());
        Assert.Contains("Billing charges failing", audit.GetProperty("body").GetString(), StringComparison.Ordinal);
    }

    [Fact]
    public async Task Create_QueryThatDoesNotParse_NamesTheFieldAndWhere()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();

        using var response = await admin.PostAsJsonAsync(_rules, Rule(query: "service:billing AND ("));
        var problem = await response.Content.ReadFromJsonAsync<JsonElement>();

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        var query = Assert.Single(problem.GetProperty("errors").GetProperty("query").EnumerateArray());
        Assert.StartsWith("At character", query.GetString(), StringComparison.Ordinal);
    }

    [Fact]
    public async Task Update_ChangedQuery_StartsANewVersionAndDeleteRemovesIt()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        using var made = await admin.PostAsJsonAsync(_rules, Rule());
        var id = (await made.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetGuid();

        using var renamed = await admin.PutAsJsonAsync($"{_rules}/{id}", Rule(name: "Charges failing"));
        using var changed = await admin.PutAsJsonAsync(
            $"{_rules}/{id}",
            Rule(query: "service:billing AND level>=warning"));
        var afterRename = await renamed.Content.ReadFromJsonAsync<JsonElement>();
        var afterChange = await changed.Content.ReadFromJsonAsync<JsonElement>();
        using var deleted = await admin.DeleteAsync(new Uri($"{_rules}/{id}", UriKind.Relative));
        using var again = await admin.DeleteAsync(new Uri($"{_rules}/{id}", UriKind.Relative));

        Assert.Equal(1, afterRename.GetProperty("version").GetInt32());
        Assert.Equal(2, afterChange.GetProperty("version").GetInt32());
        Assert.Equal(HttpStatusCode.NoContent, deleted.StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, again.StatusCode);
    }

    [Fact]
    public async Task Create_SameNameTwice_IsAConflict()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();

        using var first = await admin.PostAsJsonAsync(_rules, Rule());
        using var second = await admin.PostAsJsonAsync(_rules, Rule(name: "BILLING CHARGES FAILING"));

        Assert.Equal(HttpStatusCode.Created, first.StatusCode);
        Assert.Equal(HttpStatusCode.Conflict, second.StatusCode);
    }

    [Fact]
    public async Task Create_AsViewer_IsForbiddenButReadingIsAllowed()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        using var viewer = await CreateUserAsync(factory, admin, "Viewer");

        using var list = await viewer.GetAsync(new Uri(_rules, UriKind.Relative));
        using var forbidden = await viewer.PostAsJsonAsync(_rules, Rule());

        Assert.Equal(HttpStatusCode.OK, list.StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, forbidden.StatusCode);
    }

    [Fact]
    public async Task Create_EditorOfStagingOnProductionOrHiddenText_IsRefusedByTheField()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        using var editor = await StagingEditorAsync(factory, admin);

        using var production = await editor.PostAsJsonAsync(_rules, Rule());
        using var text = await editor.PostAsJsonAsync(
            _rules,
            Rule(query: "service:billing AND \"reset token\"", environment: "staging"));
        using var staging = await editor.PostAsJsonAsync(_rules, Rule(environment: "staging"));
        var refused = await production.Content.ReadFromJsonAsync<JsonElement>();
        var hidden = await text.Content.ReadFromJsonAsync<JsonElement>();

        Assert.Equal(HttpStatusCode.BadRequest, production.StatusCode);
        Assert.True(refused.GetProperty("errors").TryGetProperty("environment", out _));
        Assert.Equal(HttpStatusCode.BadRequest, text.StatusCode);
        Assert.True(hidden.GetProperty("errors").TryGetProperty("query", out _));
        Assert.Equal(HttpStatusCode.Created, staging.StatusCode);
    }

    private static async Task<HttpClient> StagingEditorAsync(VeyraApiFactory factory, HttpClient admin)
    {
        using var team = await admin.PostAsJsonAsync(
            "/api/v1/teams",
            new
            {
                name = "Staging",
                areas = new Dictionary<string, string> { ["logs"] = "view", ["alerts"] = "edit" },
                simpleOnly = false,
                showSqlText = true,
                showLogBodies = false,
                showRequestDetails = true,
                environments = new[] { "staging" },
                blocks = (string[]?)null,
            });
        team.EnsureSuccessStatusCode();
        var id = (await team.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetString();

        using var user = await admin.PostAsJsonAsync(
            "/api/v1/users",
            new
            {
                email = "stella@example.com",
                displayName = "Stella",
                role = "Editor",
                password = _password,
                teams = new[] { id },
            });
        user.EnsureSuccessStatusCode();

        return await factory.CreateSignedInClientAsync("stella@example.com", _password);
    }

    private static object Rule(
        string name = "Billing charges failing",
        string query = "service:billing AND level>=error",
        string environment = "production") =>
        new
        {
            name,
            query,
            environment,
            subjectKind = "service",
            subjectName = "billing",
            windowMinutes = 5,
            comparison = "above",
            threshold = 5,
            severity = "critical",
            meaning = "Customers cannot pay.",
            fix = "Check the card provider's status page.",
        };

    private static async Task<HttpClient> CreateUserAsync(VeyraApiFactory factory, HttpClient admin, string role)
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
                teams = new[] { VeyraApiFactory.EveryoneTeam },
            });
        created.EnsureSuccessStatusCode();

        return await factory.CreateSignedInClientAsync(email, _password);
    }

    // The audit writer chains in the background: wait for the record.
    private static async Task<JsonElement> WaitForAuditAsync(HttpClient reader, string action)
    {
        var deadline = DateTime.UtcNow + TimeSpan.FromSeconds(10);

        while (true)
        {
            var from = Uri.EscapeDataString(DateTimeOffset.UtcNow.AddDays(-1).ToString("O"));
            var page = await reader.GetFromJsonAsync<JsonElement>(
                $"/api/v1/audit?action={Uri.EscapeDataString(action)}&from={from}");
            var records = page.GetProperty("records").EnumerateArray().ToList();

            if (records.Count > 0)
            {
                return records[0];
            }

            Assert.True(DateTime.UtcNow < deadline, $"No {action} record arrived in time.");
            await Task.Delay(100);
        }
    }
}
