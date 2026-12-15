using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.Extensions.DependencyInjection;
using Veyra.Alerting.Alerts;
using Veyra.Core.Alerts;
using Veyra.Testing;

namespace Veyra.Api.Tests.Alerting;

/// <summary>Ignoring an alert on one line or one target (ADR 0031).</summary>
[Collection(PostgresGroup.Name)]
public class AlertIgnoreEndpointTests(PostgresFixture postgres)
{
    private const string _password = "another long secret";

    [Fact]
    public async Task Ignore_OpenAlertsLine_EndsItAsIgnoredAndListsTheIgnoreUntilStopped()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        var alert = await OpenDiskAlertAsync(factory, "/boot");

        using var made = await admin.PostAsJsonAsync(
            "/api/v1/alerts/ignores",
            new { rule = "disk-space", kind = "host", name = "web-01", part = "/boot", hours = 24 });
        var ignore = await made.Content.ReadFromJsonAsync<JsonElement>();
        var details = await admin.GetFromJsonAsync<JsonElement>($"/api/v1/alerts/{alert.Id}");
        var listed = await admin.GetFromJsonAsync<JsonElement>("/api/v1/alerts/ignores?rule=disk-space");
        var ofTarget = await admin.GetFromJsonAsync<JsonElement>("/api/v1/alerts/ignores?kind=host&name=web-01");

        Assert.Equal(HttpStatusCode.Created, made.StatusCode);
        Assert.Equal(
            ("disk-space", "host", "web-01", "/boot", "Root"),
            (
                ignore.GetProperty("rule").GetString(),
                ignore.GetProperty("kind").GetString(),
                ignore.GetProperty("name").GetString(),
                ignore.GetProperty("part").GetString(),
                ignore.GetProperty("by").GetString()));
        Assert.Equal(JsonValueKind.String, ignore.GetProperty("until").ValueKind);
        Assert.Equal(JsonValueKind.String, details.GetProperty("resolvedAt").ValueKind);
        var ended = details.GetProperty("events").EnumerateArray().Last();
        Assert.Equal(("Ignored", "Root"), (ended.GetProperty("kind").GetString(), ended.GetProperty("by").GetString()));
        Assert.Single(listed.EnumerateArray());
        Assert.Single(ofTarget.EnumerateArray());

        var id = ignore.GetProperty("id").GetGuid();
        using var stopped = await admin.DeleteAsync(new Uri($"/api/v1/alerts/ignores/{id}", UriKind.Relative));
        using var again = await admin.DeleteAsync(new Uri($"/api/v1/alerts/ignores/{id}", UriKind.Relative));
        var after = await admin.GetFromJsonAsync<JsonElement>("/api/v1/alerts/ignores");

        Assert.Equal(HttpStatusCode.NoContent, stopped.StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, again.StatusCode);
        Assert.Empty(after.EnumerateArray());
    }

    [Fact]
    public async Task Ignore_WithoutPartOrHours_CoversEveryPartUntilUndone()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        await OpenDiskAlertAsync(factory, "/");
        await OpenDiskAlertAsync(factory, "/boot");

        using var made = await admin.PostAsJsonAsync(
            "/api/v1/alerts/ignores",
            new { rule = "disk-space", kind = "host", name = "web-01" });
        var ignore = await made.Content.ReadFromJsonAsync<JsonElement>();
        var open = await factory.Services
            .GetRequiredService<AlertStore>()
            .ListOpenAsync(AlertRules.DiskSpace, CancellationToken.None);

        Assert.Equal(HttpStatusCode.Created, made.StatusCode);
        Assert.Equal(JsonValueKind.Null, ignore.GetProperty("part").ValueKind);
        Assert.Equal(JsonValueKind.Null, ignore.GetProperty("until").ValueKind);
        Assert.Empty(open);
    }

    [Fact]
    public async Task Ignore_AsViewer_IsForbiddenButReadingIsAllowedAndEditorsMayIgnore()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        using var viewer = await CreateUserAsync(factory, admin, "Viewer");
        using var editor = await CreateUserAsync(factory, admin, "Editor");
        var body = new { rule = "disk-space", kind = "host", name = "web-01" };

        using var list = await viewer.GetAsync(new Uri("/api/v1/alerts/ignores", UriKind.Relative));
        using var forbidden = await viewer.PostAsJsonAsync("/api/v1/alerts/ignores", body);
        using var allowed = await editor.PostAsJsonAsync("/api/v1/alerts/ignores", body);

        Assert.Equal(HttpStatusCode.OK, list.StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, forbidden.StatusCode);
        Assert.Equal(HttpStatusCode.Created, allowed.StatusCode);
    }

    [Theory]
    [InlineData("no-such-rule", "host", "web-01", 24)]
    [InlineData("disk-space", "planet", "web-01", 24)]
    [InlineData("disk-space", "host", "", 24)]
    [InlineData("disk-space", "host", "web-01", 0)]
    [InlineData("disk-space", "host", "web-01", 10000)]
    public async Task Ignore_BadRequest_IsRejected(string rule, string kind, string name, int hours)
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();

        using var response = await admin.PostAsJsonAsync(
            "/api/v1/alerts/ignores",
            new { rule, kind, name, hours });

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    [Fact]
    public async Task Ignore_EditorWhoSeesOneEnvironment_IsForbiddenToSetOrUndoIt()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        using var made = await admin.PostAsJsonAsync(
            "/api/v1/alerts/ignores",
            new { rule = "disk-space", kind = "host", name = "web-01" });
        var id = (await made.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetGuid();
        using var editor = await StagingEditorAsync(factory, admin);

        // An ignore silences its rule on the target in every environment, so a staging Editor may not set one.
        using var set = await editor.PostAsJsonAsync(
            "/api/v1/alerts/ignores",
            new { rule = "error-rate", kind = "service", name = "payments" });
        using var undo = await editor.DeleteAsync(new Uri($"/api/v1/alerts/ignores/{id}", UriKind.Relative));

        Assert.Equal(HttpStatusCode.Forbidden, set.StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, undo.StatusCode);
    }

    private static async Task<HttpClient> StagingEditorAsync(VeyraApiFactory factory, HttpClient admin)
    {
        using var team = await admin.PostAsJsonAsync(
            "/api/v1/teams",
            new
            {
                name = "Staging",
                areas = new Dictionary<string, string> { ["alerts"] = "edit" },
                simpleOnly = false,
                showSqlText = true,
                showLogBodies = true,
                showRequestDetails = true,
                environments = new[] { "staging" },
                blocks = (string[]?)null,
            });
        team.EnsureSuccessStatusCode();
        var teamId = (await team.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetString();

        using var user = await admin.PostAsJsonAsync(
            "/api/v1/users",
            new
            {
                email = "stella@example.com",
                displayName = "Stella",
                role = "Editor",
                password = _password,
                teams = new[] { teamId },
            });
        user.EnsureSuccessStatusCode();

        return await factory.CreateSignedInClientAsync("stella@example.com", _password);
    }

    private static async Task<AlertState> OpenDiskAlertAsync(VeyraApiFactory factory, string part)
    {
        var now = DateTimeOffset.UtcNow;
        var alert = new AlertState(
            Guid.CreateVersion7(),
            AlertRules.DiskSpace,
            "production",
            AlertSubject.Host("web-01", part),
            AlertSeverity.Warning,
            0.92,
            0.92,
            0.9,
            TimeSpan.FromMinutes(5),
            now.AddMinutes(-20),
            now,
            null);
        await factory.Services.GetRequiredService<AlertStore>().InsertAsync(alert, CancellationToken.None);

        return alert;
    }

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
}
