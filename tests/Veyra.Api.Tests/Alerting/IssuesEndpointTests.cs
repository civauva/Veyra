using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.Extensions.DependencyInjection;
using Veyra.Alerting.Issues;
using Veyra.Core.Telemetry;
using Veyra.Testing;

namespace Veyra.Api.Tests.Alerting;

/// <summary>Issues over the API, from stored errors to resolving one (VEY-98, ADR 0036).</summary>
[Collection(PostgresGroup.Name)]
public class IssuesEndpointTests(PostgresFixture postgres)
{
    private const string _password = "another long secret";

    [Fact]
    public async Task Issues_StoredErrors_AreListedOpenedAndResolved_AndAViewerOnlyReads()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        using var viewer = await ViewerAsync(factory, admin);
        await factory.Services.GetRequiredService<ILogWriter>().WriteAsync(Errors(), CancellationToken.None);
        await factory.Services.GetRequiredService<IssueTracker>().RunAsync(CancellationToken.None);

        var list = await viewer.GetFromJsonAsync<JsonElement>("/api/v1/issues");
        var issue = Assert.Single(list.GetProperty("items").EnumerateArray());
        var id = issue.GetProperty("id").GetInt64();
        var details = await viewer.GetFromJsonAsync<JsonElement>($"/api/v1/issues/{id}");
        using var refused = await viewer.PostAsync(new Uri($"/api/v1/issues/{id}/resolve", UriKind.Relative), null);
        using var resolved = await admin.PostAsync(new Uri($"/api/v1/issues/{id}/resolve", UriKind.Relative), null);
        var open = await viewer.GetFromJsonAsync<JsonElement>("/api/v1/issues");
        var all = await viewer.GetFromJsonAsync<JsonElement>("/api/v1/issues?state=all");

        Assert.Equal(
            ("shop-api", "System.TimeoutException", "PspClient.Authorize", 3L, 2, "Open"),
            (issue.GetProperty("service").GetString(),
                issue.GetProperty("type").GetString(),
                issue.GetProperty("function").GetString(),
                issue.GetProperty("count").GetInt64(),
                issue.GetProperty("users").GetInt32(),
                issue.GetProperty("state").GetString()));
        Assert.Equal(
            "service:shop-api env:production exception.type:System.TimeoutException "
                + "code.function.name:PspClient.Authorize",
            details.GetProperty("query").GetString());
        Assert.Equal("/orders", details.GetProperty("routes")[0].GetProperty("route").GetString());
        Assert.Equal((HttpStatusCode.Forbidden, HttpStatusCode.OK), (refused.StatusCode, resolved.StatusCode));
        Assert.Empty(open.GetProperty("items").EnumerateArray());
        var kept = Assert.Single(all.GetProperty("items").EnumerateArray());
        Assert.Equal(
            ("Resolved", "Root"),
            (kept.GetProperty("state").GetString(), kept.GetProperty("stateChangedBy").GetString()));
    }

    [Fact]
    public async Task Issues_BadStateOrWindow_AndUnknownIssue_AreRefused()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();

        using var state = await admin.GetAsync(new Uri("/api/v1/issues?state=closed", UriKind.Relative));
        using var window = await admin.GetAsync(
            new Uri("/api/v1/issues?from=2026-01-01T00:00:00Z&to=2026-11-01T00:00:00Z", UriKind.Relative));
        using var unknown = await admin.GetAsync(new Uri("/api/v1/issues/9999", UriKind.Relative));
        using var resolveUnknown = await admin.PostAsync(
            new Uri("/api/v1/issues/9999/resolve", UriKind.Relative),
            null);

        Assert.Equal(
            (HttpStatusCode.BadRequest, HttpStatusCode.BadRequest, HttpStatusCode.NotFound, HttpStatusCode.NotFound),
            (state.StatusCode, window.StatusCode, unknown.StatusCode, resolveUnknown.StatusCode));
    }

    [Fact]
    public async Task ClearTelemetry_DeletesTheIssuesToo()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        await factory.Services.GetRequiredService<ILogWriter>().WriteAsync(Errors(), CancellationToken.None);
        await factory.Services.GetRequiredService<IssueTracker>().RunAsync(CancellationToken.None);

        using var cleared = await admin.PostAsJsonAsync(
            "/api/v1/settings/clear-telemetry",
            new { confirm = admin.BaseAddress!.Host });
        var after = await admin.GetFromJsonAsync<JsonElement>("/api/v1/issues?state=all");

        Assert.Equal(HttpStatusCode.NoContent, cleared.StatusCode);
        Assert.Empty(after.GetProperty("items").EnumerateArray());
    }

    private static LogRecord[] Errors()
    {
        var now = DateTimeOffset.UtcNow;

        return
        [
            Error(now.AddMinutes(-3), "lena"),
            Error(now.AddMinutes(-2), "tom"),
            Error(now.AddMinutes(-1), "lena"),
            new LogRecord(now, now, LogSeverity.Information, "Information", "Order created", "shop-api", "production",
                null, null, new Dictionary<string, string>(), new Dictionary<string, string>()),
        ];
    }

    private static LogRecord Error(DateTimeOffset at, string user) =>
        new(
            at,
            at,
            LogSeverity.Error,
            "Error",
            "Payment failed",
            "shop-api",
            "production",
            null,
            null,
            new Dictionary<string, string>
            {
                ["exception.type"] = "System.TimeoutException",
                ["exception.message"] = "The PSP did not answer",
                ["code.function.name"] = "PspClient.Authorize",
                ["enduser.id"] = user,
                ["http.route"] = "/orders",
            },
            new Dictionary<string, string> { ["service.name"] = "shop-api", ["service.version"] = "2.4.1" });

    private static async Task<HttpClient> ViewerAsync(VeyraApiFactory factory, HttpClient admin)
    {
        using var created = await admin.PostAsJsonAsync(
            "/api/v1/users",
            new
            {
                email = "ana@example.com",
                displayName = "Ana",
                role = "Viewer",
                password = _password,
                teams = new[] { VeyraApiFactory.EveryoneTeam },
            });
        created.EnsureSuccessStatusCode();

        return await factory.CreateSignedInClientAsync("ana@example.com", _password);
    }
}
