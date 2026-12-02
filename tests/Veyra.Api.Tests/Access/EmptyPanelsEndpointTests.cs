using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Veyra.Testing;

namespace Veyra.Api.Tests.Access;

/// <summary>Hide empty panels or show them all, kept per person on the account (VEY-160, ADR 0054).</summary>
[Collection(PostgresGroup.Name)]
public class EmptyPanelsEndpointTests(PostgresFixture postgres)
{
    [Fact]
    public async Task Session_NewAccount_HidesEmptyPanels()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();

        var session = await admin.GetFromJsonAsync<JsonElement>("/api/v1/session");

        Assert.False(session.GetProperty("showEmptyPanels").GetBoolean());
    }

    [Fact]
    public async Task PutPanels_ShowAll_IsKeptOnTheSession()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();

        using var put = await admin.PutAsJsonAsync("/api/v1/account/panels", new { showEmpty = true });
        var session = await admin.GetFromJsonAsync<JsonElement>("/api/v1/session");

        Assert.Equal(HttpStatusCode.NoContent, put.StatusCode);
        Assert.True(session.GetProperty("showEmptyPanels").GetBoolean());
    }

    [Fact]
    public async Task PutPanels_HideEmptyAgain_IsKeptOnTheSession()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        using var first = await admin.PutAsJsonAsync("/api/v1/account/panels", new { showEmpty = true });

        using var put = await admin.PutAsJsonAsync("/api/v1/account/panels", new { showEmpty = false });
        var session = await admin.GetFromJsonAsync<JsonElement>("/api/v1/session");

        Assert.Equal(HttpStatusCode.NoContent, put.StatusCode);
        Assert.False(session.GetProperty("showEmptyPanels").GetBoolean());
    }
}
