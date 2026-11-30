using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using Microsoft.Extensions.DependencyInjection;
using Veyra.Core.Audit;
using Veyra.Core.Telemetry;
using Veyra.Testing;

namespace Veyra.Api.Tests.Audit;

/// <summary>
/// The audit trail end to end (VEY-100, ADR 0041): an application's audit event reaches the trail and not the logs,
/// only Admins and named auditors read it, and every read is recorded in it.
/// </summary>
[Collection(PostgresGroup.Name)]
public class AuditEndpointTests(PostgresFixture postgres)
{
    private const string _password = "another long secret";

    [Fact]
    public async Task OtlpAuditEvent_GoesToTheAuditTrail_AndNotToTheLogs()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        using var sender = await SenderAsync(factory, admin);

        using var sent = await sender.PostAsync(
            new Uri("/v1/logs", UriKind.Relative),
            new StringContent(
                """
                {"resourceLogs":[{"resource":{"attributes":[
                  {"key":"service.name","value":{"stringValue":"vpower"}},
                  {"key":"deployment.environment.name","value":{"stringValue":"production"}}]},
                 "scopeLogs":[{"logRecords":[{"severityNumber":9,"eventName":"audit.role.granted",
                  "body":{"stringValue":"Gave marko.p the Admin role"},
                  "attributes":[{"key":"enduser.id","value":{"stringValue":"ana.k"}},
                                {"key":"audit.target","value":{"stringValue":"user marko.p"}}]}]}]}]}
                """,
                Encoding.UTF8,
                "application/json"));
        sent.EnsureSuccessStatusCode();

        var record = await WaitForAuditAsync(admin, "audit.role.granted");
        var logs = await factory.Services.GetRequiredService<ILogSearch>().SearchAsync(
            new LogQuery(
                DateTimeOffset.UtcNow.AddDays(-1),
                DateTimeOffset.UtcNow.AddDays(1),
                null,
                null,
                null,
                null,
                10,
                null),
            CancellationToken.None);

        Assert.Equal(
            ("vpower", "ana.k", "user marko.p"),
            (record.GetProperty("service").GetString(),
                record.GetProperty("actor").GetString(),
                record.GetProperty("target").GetString()));
        Assert.DoesNotContain(logs.Items, log => log.Record.Body == "Gave marko.p the Admin role");
    }

    [Fact]
    public async Task List_ViewerWithoutTheSwitch_IsForbidden_AndWithItMayRead()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        var id = await AddViewerAsync(admin);
        using var viewer = await factory.CreateSignedInClientAsync("auditor@example.com", _password);

        using var before = await viewer.GetAsync(new Uri("/api/v1/audit", UriKind.Relative));
        (await admin.PatchAsJsonAsync($"/api/v1/users/{id}", new { auditor = true })).EnsureSuccessStatusCode();
        using var after = await viewer.GetAsync(new Uri("/api/v1/audit", UriKind.Relative));
        using var check = await viewer.PostAsync(new Uri("/api/v1/audit/check", UriKind.Relative), null);
        var session = await viewer.GetFromJsonAsync<JsonElement>("/api/v1/session");

        Assert.Equal(HttpStatusCode.Forbidden, before.StatusCode);
        Assert.Equal(HttpStatusCode.OK, after.StatusCode);
        Assert.True(session.GetProperty("mayReadAudit").GetBoolean());
        Assert.Equal(HttpStatusCode.Forbidden, check.StatusCode);

        // Granting the switch is itself in the trail.
        var granted = await WaitForAuditAsync(admin, VeyraAudit.ReaderGranted);
        Assert.Equal("user auditor@example.com", granted.GetProperty("target").GetString());
    }

    [Fact]
    public async Task List_EveryRead_IsRecordedInTheTrail()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();

        (await admin.GetAsync(new Uri("/api/v1/audit?actor=ana.k", UriKind.Relative))).EnsureSuccessStatusCode();
        var read = await WaitForAuditAsync(admin, VeyraAudit.Read);

        Assert.Contains("actor ana.k", read.GetProperty("target").GetString(), StringComparison.Ordinal);
    }

    [Fact]
    public async Task Export_GivesCsv_AndIsRecorded()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        await factory.Services.GetRequiredService<IAuditWriter>().WriteAsync(
            [Record("=cmd|' /C calc'!A0")],
            CancellationToken.None);

        using var response = await admin.GetAsync(new Uri("/api/v1/audit/export", UriKind.Relative));
        var csv = await response.Content.ReadAsStringAsync();

        Assert.Equal("text/csv", response.Content.Headers.ContentType?.MediaType);
        Assert.StartsWith("sequence,time,chainedAt,application", csv, StringComparison.Ordinal);
        Assert.Contains("'=cmd|' /C calc'!A0", csv, StringComparison.Ordinal);
        Assert.Equal(VeyraAudit.Export, (await WaitForAuditAsync(admin, VeyraAudit.Export)).GetProperty("action")
            .GetString());
    }

    [Fact]
    public async Task Check_Admin_ChecksTheChainNow()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        await factory.Services.GetRequiredService<IAuditWriter>().WriteAsync([Record("ana.k")], CancellationToken.None);

        using var response = await admin.PostAsync(new Uri("/api/v1/audit/check", UriKind.Relative), null);
        var check = await response.Content.ReadFromJsonAsync<JsonElement>();

        Assert.True(check.GetProperty("intact").GetBoolean());
        Assert.True(check.GetProperty("records").GetInt64() >= 1);
    }

    [Fact]
    public async Task ClearAllTelemetry_LeavesTheAuditTrail()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        await factory.Services.GetRequiredService<IAuditWriter>().WriteAsync([Record("ana.k")], CancellationToken.None);

        (await admin.PostAsJsonAsync("/api/v1/settings/clear-telemetry", new { confirm = admin.BaseAddress!.Host }))
            .EnsureSuccessStatusCode();
        var now = DateTimeOffset.UtcNow;
        var trail = await factory.Services.GetRequiredService<IAuditTrail>().ListAsync(
            new AuditQuery(now.AddDays(-1), now.AddDays(1), "ana.k", null, null, null, null, 10),
            CancellationToken.None);

        Assert.Single(trail);
    }

    private static AuditRecord Record(string actor) => new(
        DateTimeOffset.UtcNow,
        "vpower",
        "production",
        "audit.role.granted",
        actor,
        "user marko.p",
        "success",
        "Gave marko.p the Admin role",
        null,
        null,
        new Dictionary<string, string>(),
        new Dictionary<string, string>());

    private static async Task<Guid> AddViewerAsync(HttpClient admin)
    {
        using var created = await admin.PostAsJsonAsync(
            "/api/v1/users",
            new
            {
                email = "auditor@example.com",
                displayName = "Auditor",
                role = "Viewer",
                password = _password,
                teams = new[] { VeyraApiFactory.EveryoneTeam },
            });
        created.EnsureSuccessStatusCode();

        return (await created.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetGuid();
    }

    private static async Task<HttpClient> SenderAsync(VeyraApiFactory factory, HttpClient admin)
    {
        using var response = await admin.PostAsJsonAsync("/api/v1/ingestion-keys", new { name = "vpower" });
        response.EnsureSuccessStatusCode();
        var key = (await response.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("secret").GetString();
        var client = factory.CreateHttpsClient();
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", key);

        return client;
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
