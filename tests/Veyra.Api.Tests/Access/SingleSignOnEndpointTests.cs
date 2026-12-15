using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Veyra.Testing;

namespace Veyra.Api.Tests.Access;

/// <summary>
/// Single sign-on end to end against a provider inside the test (VEY-13, ADR 0008): the code flow with PKCE, the
/// person created with their mapped role, a refusal sent back to the sign-in page, and an Admin's test sign-in.
/// </summary>
[Collection(PostgresGroup.Name)]
public class SingleSignOnEndpointTests(PostgresFixture postgres)
{
    [Fact]
    public async Task SignIn_RoundTrip_StartsASessionWithTheMappedRole()
    {
        await using var veyra = await VeyraApiFactory.CreateAsync(postgres, FakeIdentityProvider.Settings());
        var provider = new FakeIdentityProvider();
        await using var factory = provider.Serve(veyra);
        using var browser = FakeIdentityProvider.Client(factory);

        var offer = await browser.GetFromJsonAsync<JsonElement>("/api/v1/session/provider");
        using var start = await browser.GetAsync(
            new Uri("/api/v1/session/provider/start?returnUrl=/logs", UriKind.Relative));
        using var callback = await provider.AnswerAsync(browser, start);
        using var complete = await browser.GetAsync(callback.Headers.Location);
        var session = await browser.GetFromJsonAsync<JsonElement>("/api/v1/session");

        Assert.Equal(
            (true, "Example"),
            (offer.GetProperty("enabled").GetBoolean(), offer.GetProperty("name").GetString()));
        Assert.Equal(HttpStatusCode.Redirect, start.StatusCode);
        Assert.StartsWith(
            "https://login.example.com/authorize?",
            start.Headers.Location!.ToString(),
            StringComparison.Ordinal);
        Assert.Contains("code_challenge_method=S256", start.Headers.Location.Query, StringComparison.Ordinal);
        Assert.False(string.IsNullOrEmpty(provider.CodeVerifier));
        Assert.Equal("/logs", complete.Headers.Location!.ToString());
        Assert.Equal(
            ("ana@example.com", "Editor"),
            (session.GetProperty("email").GetString(), session.GetProperty("role").GetString()));
    }

    [Theory]
    [InlineData("%2F%09%2Fevil.example")]
    [InlineData("%2F%5Cevil.example")]
    [InlineData("https%3A%2F%2Fevil.example")]
    public async Task SignIn_ReturnUrlToAnotherSite_EndsInsideVeyra(string returnUrl)
    {
        await using var veyra = await VeyraApiFactory.CreateAsync(postgres, FakeIdentityProvider.Settings());
        var provider = new FakeIdentityProvider();
        await using var factory = provider.Serve(veyra);
        using var browser = FakeIdentityProvider.Client(factory);

        using var start = await browser.GetAsync(
            new Uri($"/api/v1/session/provider/start?returnUrl={returnUrl}", UriKind.Relative));
        using var callback = await provider.AnswerAsync(browser, start);
        using var complete = await browser.GetAsync(callback.Headers.Location);

        Assert.Equal("/", complete.Headers.Location!.ToString());
    }

    [Fact]
    public async Task SignIn_NoRoleAndNoDefault_GoesBackToTheSignInPageWithTheReason()
    {
        await using var veyra = await VeyraApiFactory.CreateAsync(postgres, FakeIdentityProvider.Settings("None"));
        var provider = new FakeIdentityProvider { Person = ("ivan", "ivan@example.com", "Ivan", ["Finance"]) };
        await using var factory = provider.Serve(veyra);
        using var browser = FakeIdentityProvider.Client(factory);

        using var start = await browser.GetAsync(new Uri("/api/v1/session/provider/start", UriKind.Relative));
        using var callback = await provider.AnswerAsync(browser, start);
        using var complete = await browser.GetAsync(callback.Headers.Location);
        using var session = await browser.GetAsync(new Uri("/api/v1/session", UriKind.Relative));

        Assert.Equal("/?sso=no-role", complete.Headers.Location!.ToString());
        Assert.Equal(HttpStatusCode.Unauthorized, session.StatusCode);
    }

    [Fact]
    public async Task Start_Off_GoesBackToTheSignInPage()
    {
        await using var veyra = await VeyraApiFactory.CreateAsync(postgres);
        using var browser = FakeIdentityProvider.Client(veyra);

        var offer = await browser.GetFromJsonAsync<JsonElement>("/api/v1/session/provider");
        using var start = await browser.GetAsync(new Uri("/api/v1/session/provider/start", UriKind.Relative));

        Assert.False(offer.GetProperty("enabled").GetBoolean());
        Assert.Equal("/?sso=off", start.Headers.Location!.ToString());
    }

    [Fact]
    public async Task Test_Admin_SaysWhatWouldHappen_AndSignsNobodyIn()
    {
        var settings = FakeIdentityProvider.Settings()
            .Select(setting => setting.Key.EndsWith(":Enabled", StringComparison.Ordinal)
                ? (setting.Key, "false")
                : setting)
            .ToArray();
        await using var veyra = await VeyraApiFactory.CreateAsync(postgres, settings);
        var provider = new FakeIdentityProvider { Person = ("boss", "boss@example.com", "Boss", ["Veyra.Admin"]) };
        await using var factory = provider.Serve(veyra);
        using var admin = await SignInAdminAsync(veyra, factory);

        using var start = await admin.GetAsync(new Uri("/api/v1/session/provider/test", UriKind.Relative));
        using var callback = await provider.AnswerAsync(admin, start);
        using var tested = await admin.GetAsync(callback.Headers.Location);
        var result = await admin.GetFromJsonAsync<JsonElement>("/api/v1/session/provider/test-result");
        var session = await admin.GetFromJsonAsync<JsonElement>("/api/v1/session");

        Assert.Equal("/settings?section=Security&ssoTest=done", tested.Headers.Location!.ToString());
        Assert.Equal(
            ("boss@example.com", "Admin", false, false),
            (result.GetProperty("email").GetString(),
                result.GetProperty("role").GetString(),
                result.GetProperty("existing").GetBoolean(),
                result.GetProperty("enabled").GetBoolean()));
        Assert.Equal(VeyraApiFactory.AdminEmail, session.GetProperty("email").GetString());
    }

    // The Admin signs in with a password on the factory that knows the provider, so the test runs in one browser.
    private static async Task<HttpClient> SignInAdminAsync(
        VeyraApiFactory veyra,
        Microsoft.AspNetCore.Mvc.Testing.WebApplicationFactory<Program> factory)
    {
        (await veyra.CreateAdminClientAsync()).Dispose();
        var admin = FakeIdentityProvider.Client(factory);
        using var signIn = await admin.PostAsJsonAsync(
            "/api/v1/session",
            new { email = VeyraApiFactory.AdminEmail, password = VeyraApiFactory.AdminPassword });
        signIn.EnsureSuccessStatusCode();

        return admin;
    }
}
