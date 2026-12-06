using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Veyra.Testing;

namespace Veyra.Api.Tests.Access;

/// <summary>Teams decide what each person may open, enforced on the server (VEY-134, ADR 0047).</summary>
[Collection(PostgresGroup.Name)]
public class TeamAccessEndpointTests(PostgresFixture postgres)
{
    private const string _password = "a long enough secret";

    [Fact]
    public async Task Person_InNoTeam_OpensNothingAndTheSessionSaysSo()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        await CreateAsync(admin, "sara@example.com", "Editor", []);
        using var sara = await factory.CreateSignedInClientAsync("sara@example.com", _password);

        using var logs = await sara.GetAsync(new Uri("/api/v1/logs", UriKind.Relative));
        var session = await sara.GetFromJsonAsync<JsonElement>("/api/v1/session");

        Assert.Equal(HttpStatusCode.Forbidden, logs.StatusCode);
        Assert.Empty(session.GetProperty("access").GetProperty("areas").EnumerateObject());
        Assert.False(session.GetProperty("mayReadAudit").GetBoolean());
    }

    [Fact]
    public async Task Person_InATeam_OpensItsAreasAndOnlyThem()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        var support = await CreateTeamAsync(admin, "Support", new { logs = "view", topology = "view" }, simpleOnly: true);
        await CreateAsync(admin, "luka@example.com", "Editor", [support]);
        using var luka = await factory.CreateSignedInClientAsync("luka@example.com", _password);

        using var logs = await luka.GetAsync(new Uri("/api/v1/logs", UriKind.Relative));
        using var traces = await luka.GetAsync(new Uri("/api/v1/traces", UriKind.Relative));
        using var topology = await luka.GetAsync(new Uri("/api/v1/topology", UriKind.Relative));
        using var logsCount = await luka.GetAsync(new Uri("/api/v1/logs/count", UriKind.Relative));
        using var tracesCount = await luka.GetAsync(new Uri("/api/v1/traces/count", UriKind.Relative));
        using var parse = await luka.GetAsync(new Uri("/api/v1/explore/parse?q=service%3Aorders", UriKind.Relative));
        var session = await luka.GetFromJsonAsync<JsonElement>("/api/v1/session");

        Assert.Equal(HttpStatusCode.OK, logs.StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, traces.StatusCode);

        // Explore's tabs count as their own lists read, so each keeps to its area; the parse reads no telemetry.
        Assert.Equal(HttpStatusCode.OK, logsCount.StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, tracesCount.StatusCode);
        Assert.Equal(HttpStatusCode.OK, parse.StatusCode);

        // Topology opens to view, and Support keeps its people to the Simple view: the map comes trimmed (ADR 0052).
        Assert.Equal(HttpStatusCode.OK, topology.StatusCode);
        Assert.False((await topology.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("mayEdit").GetBoolean());
        Assert.True(session.GetProperty("access").GetProperty("simpleOnly").GetBoolean());
        Assert.Equal("view", session.GetProperty("access").GetProperty("areas").GetProperty("logs").GetString());
    }

    [Fact]
    public async Task Teams_PersonWithUsersView_ReadsThemButOnlyAdminsChangeThem()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        var people = await CreateTeamAsync(admin, "People", new { users = "view" }, simpleOnly: false);
        await CreateAsync(admin, "ivana@example.com", "Editor", [people]);
        using var ivana = await factory.CreateSignedInClientAsync("ivana@example.com", _password);

        var teams = await ivana.GetFromJsonAsync<JsonElement>("/api/v1/teams");
        using var create = await ivana.PostAsJsonAsync("/api/v1/teams", new { name = "Mine", areas = new { users = "view" } });
        using var editUsers = await admin.PostAsJsonAsync("/api/v1/teams", new { name = "Bad", areas = new { users = "edit" } });

        Assert.Equal(
            ["Everyone (today's access)", "People"],
            teams.EnumerateArray().Select(team => team.GetProperty("name").GetString()));
        Assert.Equal(HttpStatusCode.Forbidden, create.StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, editUsers.StatusCode);
    }

    [Fact]
    public async Task UserAccess_TwoTeams_SaysWhichTeamGivesEachPart()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        var payments = await CreateTeamAsync(admin, "Payments", new { logs = "view", alerts = "edit" }, simpleOnly: false);
        var dba = await CreateTeamAsync(admin, "DBA", new { logs = "view", databases = "edit" }, simpleOnly: false);
        var marko = await CreateAsync(admin, "marko@example.com", "Editor", [payments, dba]);

        var access = await admin.GetFromJsonAsync<JsonElement>($"/api/v1/users/{marko}/access");

        Assert.Equal(
            ["Payments", "DBA"],
            access.GetProperty("areaFrom").GetProperty("logs").EnumerateArray().Select(team => team.GetString()).Order().Reverse());
        Assert.Equal("edit", access.GetProperty("access").GetProperty("areas").GetProperty("databases").GetString());
    }

    private static async Task<string> CreateTeamAsync(HttpClient admin, string name, object areas, bool simpleOnly)
    {
        using var response = await admin.PostAsJsonAsync(
            "/api/v1/teams",
            new
            {
                name,
                areas,
                simpleOnly,
                showSqlText = false,
                showLogBodies = true,
                showRequestDetails = false,
                environments = (string[]?)null,
                blocks = (string[]?)null,
            });
        response.EnsureSuccessStatusCode();

        return (await response.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetString()!;
    }

    private static async Task<string> CreateAsync(HttpClient admin, string email, string role, string[] teams)
    {
        using var response = await admin.PostAsJsonAsync(
            "/api/v1/users",
            new { email, displayName = email, role, password = _password, teams });
        response.EnsureSuccessStatusCode();

        return (await response.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetString()!;
    }
}
