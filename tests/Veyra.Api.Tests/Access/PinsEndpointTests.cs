using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Veyra.Testing;

namespace Veyra.Api.Tests.Access;

/// <summary>The things a person pinned, kept on the account in the order pinned, at most ten (ADR 0058).</summary>
[Collection(PostgresGroup.Name)]
public class PinsEndpointTests(PostgresFixture postgres)
{
    private const string _sqlServer = "database:production:microsoft.sql_server SQL-01";

    [Fact]
    public async Task Session_NewAccount_HasNoPins()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();

        Assert.Empty(await PinsAsync(admin));
    }

    [Fact]
    public async Task PutPin_Things_AreOnTheSessionInTheOrderPinned()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();

        using var first = await PinAsync(admin, "service:production:checkout");
        using var second = await PinAsync(admin, _sqlServer);
        using var third = await PinAsync(admin, "host::web-01");

        Assert.Equal(HttpStatusCode.NoContent, first.StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, second.StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, third.StatusCode);
        Assert.Equal(["service:production:checkout", _sqlServer, "host::web-01"], await PinsAsync(admin));
    }

    [Fact]
    public async Task PutPin_NameWithASlash_IsKeptWholeAndUnpinned()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();

        using var put = await PinAsync(admin, "service:production:shop/api");
        var pinned = await PinsAsync(admin);
        using var unpinned = await admin.DeleteAsync(Address("service:production:shop/api"));

        Assert.Equal(HttpStatusCode.NoContent, put.StatusCode);
        Assert.Equal(["service:production:shop/api"], pinned);
        Assert.Equal(HttpStatusCode.NoContent, unpinned.StatusCode);
        Assert.Empty(await PinsAsync(admin));
    }

    [Fact]
    public async Task PutPin_PinnedAlready_KeepsItOnceInItsPlace()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        using var first = await PinAsync(admin, "service:production:checkout");
        using var second = await PinAsync(admin, "host::web-01");

        using var again = await PinAsync(admin, "service:production:checkout");

        Assert.Equal(HttpStatusCode.NoContent, again.StatusCode);
        Assert.Equal(["service:production:checkout", "host::web-01"], await PinsAsync(admin));
    }

    [Fact]
    public async Task PutPin_TenPinnedAlready_IsAConflictAndRepinningOneStillWorks()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();

        for (var index = 0; index < 10; index++)
        {
            using var pinned = await PinAsync(admin, $"service:production:s{index}");
            pinned.EnsureSuccessStatusCode();
        }

        using var eleventh = await PinAsync(admin, "service:production:s10");
        using var again = await PinAsync(admin, "service:production:s3");
        var problem = await eleventh.Content.ReadFromJsonAsync<JsonElement>();

        Assert.Equal(HttpStatusCode.Conflict, eleventh.StatusCode);
        Assert.Contains("10", problem.GetProperty("title").GetString(), StringComparison.Ordinal);
        Assert.Equal(HttpStatusCode.NoContent, again.StatusCode);
        Assert.Equal(10, (await PinsAsync(admin)).Length);
    }

    [Fact]
    public async Task DeletePin_PinnedOrNot_UnpinsAndAnswersNoContent()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        using var first = await PinAsync(admin, "service:production:checkout");
        using var second = await PinAsync(admin, _sqlServer);

        using var unpinned = await admin.DeleteAsync(Address("service:production:checkout"));
        using var never = await admin.DeleteAsync(Address("host::web-09"));

        Assert.Equal(HttpStatusCode.NoContent, unpinned.StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, never.StatusCode);
        Assert.Equal([_sqlServer], await PinsAsync(admin));
    }

    [Theory]
    [InlineData("printer:production:hp")]
    [InlineData("service:production:")]
    [InlineData("service")]
    public async Task PutPin_NotAThingsId_IsABadRequest(string thing)
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();

        using var put = await PinAsync(admin, thing);

        Assert.Equal(HttpStatusCode.BadRequest, put.StatusCode);
        Assert.Empty(await PinsAsync(admin));
    }

    [Fact]
    public async Task PutPin_LongerThanFourHundredCharacters_IsABadRequest()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();

        using var put = await PinAsync(admin, "service:production:" + new string('a', 400));

        Assert.Equal(HttpStatusCode.BadRequest, put.StatusCode);
    }

    [Fact]
    public async Task Pins_EachPerson_KeepsTheirOwn()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        using var user = await admin.PostAsJsonAsync(
            "/api/v1/users",
            new
            {
                email = "sanja@example.com",
                displayName = "Sanja",
                role = "Viewer",
                password = "a long enough secret",
                teams = new[] { VeyraApiFactory.EveryoneTeam },
            });
        user.EnsureSuccessStatusCode();
        using var other = await factory.CreateSignedInClientAsync("sanja@example.com", "a long enough secret");

        using var pinned = await PinAsync(admin, "service:production:checkout");
        using var theirs = await PinAsync(other, "host::web-01");

        Assert.Equal(["service:production:checkout"], await PinsAsync(admin));
        Assert.Equal(["host::web-01"], await PinsAsync(other));
    }

    private static Uri Address(string thing) =>
        new($"/api/v1/account/pins/{Uri.EscapeDataString(thing)}", UriKind.Relative);

    private static Task<HttpResponseMessage> PinAsync(HttpClient client, string thing) =>
        client.PutAsync(Address(thing), null);

    private static async Task<string[]> PinsAsync(HttpClient client)
    {
        var session = await client.GetFromJsonAsync<JsonElement>("/api/v1/session");

        return [.. session.GetProperty("pins").EnumerateArray().Select(pin => pin.GetString()!)];
    }
}
