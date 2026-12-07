using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Veyra.Testing;

namespace Veyra.Api.Tests.Alerting;

/// <summary>The weekly digest over the API: an email channel opts in, and Admins preview it (VEY-101).</summary>
[Collection(PostgresGroup.Name)]
public class DigestEndpointTests(PostgresFixture postgres)
{
    private const string _password = "another long secret";

    [Fact]
    public async Task Preview_ShowsTheLastSevenDays_AndTheChannelsThatReceiveIt()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        using var created = await admin.PostAsJsonAsync("/api/v1/notification-channels", Email("Team", digest: true));
        (await admin.PostAsJsonAsync("/api/v1/notification-channels", Email("On-call", digest: false)))
            .EnsureSuccessStatusCode();

        var channel = await created.Content.ReadFromJsonAsync<JsonElement>();
        var preview = await admin.GetFromJsonAsync<JsonElement>("/api/v1/digest/preview");

        Assert.Equal(HttpStatusCode.Created, created.StatusCode);
        Assert.True(channel.GetProperty("sendDigest").GetBoolean());
        Assert.StartsWith(
            "[Veyra] Weekly digest, ",
            preview.GetProperty("subject").GetString(),
            StringComparison.Ordinal);
        Assert.Contains("Alerts", preview.GetProperty("body").GetString(), StringComparison.Ordinal);
        Assert.Equal(["Team"], preview.GetProperty("channels").EnumerateArray().Select(name => name.GetString()));
        Assert.Equal(
            TimeSpan.FromDays(7),
            preview.GetProperty("to").GetDateTimeOffset() - preview.GetProperty("from").GetDateTimeOffset());
    }

    [Fact]
    public async Task Preview_Viewer_IsForbidden()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        using var user = await admin.PostAsJsonAsync(
            "/api/v1/users",
            new
            {
                email = "viewer@example.com",
                displayName = "Viewer",
                role = "Viewer",
                password = _password,
                teams = new[] { VeyraApiFactory.EveryoneTeam },
            });
        user.EnsureSuccessStatusCode();
        using var viewer = await factory.CreateSignedInClientAsync("viewer@example.com", _password);

        using var response = await viewer.GetAsync(new Uri("/api/v1/digest/preview", UriKind.Relative));

        Assert.Equal(HttpStatusCode.Forbidden, response.StatusCode);
    }

    private static object Email(string name, bool digest) => new
    {
        name,
        kind = "Email",
        enabled = true,
        sendCritical = true,
        sendWarning = false,
        sendResolved = true,
        emailRecipients = new[] { "team@example.com" },
        sendDigest = digest,
    };
}
