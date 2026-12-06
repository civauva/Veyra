using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Veyra.Testing;

namespace Veyra.Api.Tests.Access;

/// <summary>Open the only item of a list directly, kept per person on the account (VEY-202).</summary>
[Collection(PostgresGroup.Name)]
public class OpenOnlyItemEndpointTests(PostgresFixture postgres)
{
    [Fact]
    public async Task Session_NewAccount_ListsEvenTheOnlyItem()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();

        var session = await admin.GetFromJsonAsync<JsonElement>("/api/v1/session");

        Assert.False(session.GetProperty("openOnlyItem").GetBoolean());
    }

    [Fact]
    public async Task PutOnlyItem_Open_IsKeptOnTheSession()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();

        using var put = await admin.PutAsJsonAsync("/api/v1/account/only-item", new { open = true });
        var session = await admin.GetFromJsonAsync<JsonElement>("/api/v1/session");

        Assert.Equal(HttpStatusCode.NoContent, put.StatusCode);
        Assert.True(session.GetProperty("openOnlyItem").GetBoolean());
    }

    [Fact]
    public async Task PutOnlyItem_ListAgain_IsKeptOnTheSession()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        using var first = await admin.PutAsJsonAsync("/api/v1/account/only-item", new { open = true });

        using var put = await admin.PutAsJsonAsync("/api/v1/account/only-item", new { open = false });
        var session = await admin.GetFromJsonAsync<JsonElement>("/api/v1/session");

        Assert.Equal(HttpStatusCode.NoContent, put.StatusCode);
        Assert.False(session.GetProperty("openOnlyItem").GetBoolean());
    }
}
