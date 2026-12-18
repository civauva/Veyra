using System.Net.Http.Json;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Veyra.Access.Setup;
using Veyra.Query.Search;
using Veyra.Testing;

namespace Veyra.Api.Tests;

/// <summary>
/// Hosts the whole Veyra API against its own new PostgreSQL database, so a test sees exactly the startup a real
/// installation goes through: migrations, then first-run setup.
/// </summary>
internal sealed class VeyraApiFactory(
    string connectionString,
    (string Key, string Value)[] settings,
    Action<IServiceCollection>? services = null)
    : WebApplicationFactory<Program>
{
    public const string AdminEmail = "root@example.com";

    public const string AdminPassword = "correct horse battery";

    private static readonly TimeSpan _searchBudget = TimeSpan.FromMinutes(1);

    /// <summary>Creates a factory with a fresh, empty database and, optionally, settings of its own.</summary>
    public static async Task<VeyraApiFactory> CreateAsync(
        PostgresFixture postgres,
        params (string Key, string Value)[] settings) =>
        new(await postgres.CreateDatabaseConnectionStringAsync(), settings);

    /// <summary>
    /// Creates a factory with a fresh, empty database and services of the test's own in place of Veyra's, such as one
    /// that records what the API hands to another module.
    /// </summary>
    public static async Task<VeyraApiFactory> CreateAsync(
        PostgresFixture postgres,
        Action<IServiceCollection> services,
        params (string Key, string Value)[] settings) =>
        new(await postgres.CreateDatabaseConnectionStringAsync(), settings, services);

    /// <summary>
    /// Returns a client that talks HTTPS, so the <c>Secure</c> session cookie behaves as in production.
    /// </summary>
    /// <summary>
    /// The built-in team Everyone (today's access), which people get on an upgrade (ADR 0047); tests put the people they
    /// make in it, so they keep what their role gave before teams.
    /// </summary>
    public static readonly Guid EveryoneTeam = new("00000000-0000-0000-0000-000000000001");

    public HttpClient CreateHttpsClient() =>
        CreateClient(new WebApplicationFactoryClientOptions { BaseAddress = new Uri("https://localhost") });

    /// <summary>Completes first-run setup through the API and returns a client signed in as that admin.</summary>
    public async Task<HttpClient> CreateAdminClientAsync()
    {
        var token = Services.GetRequiredService<SetupService>().Token
            ?? throw new InvalidOperationException("Setup is not open; was the database not empty?");

        using var anonymous = CreateHttpsClient();
        using var setup = await anonymous.PostAsJsonAsync(
            "/api/v1/setup",
            new { token, email = AdminEmail, displayName = "Root", password = AdminPassword });
        setup.EnsureSuccessStatusCode();

        return await CreateSignedInClientAsync(AdminEmail, AdminPassword);
    }

    /// <summary>Returns a client signed in as the given user, with the antiforgery header set.</summary>
    public async Task<HttpClient> CreateSignedInClientAsync(string email, string password)
    {
        var client = CreateHttpsClient();

        using var signIn = await client.PostAsJsonAsync("/api/v1/session", new { email, password });
        signIn.EnsureSuccessStatusCode();

        var antiforgery = await client.GetFromJsonAsync<AntiforgeryResponse>("/api/v1/session/antiforgery");
        client.DefaultRequestHeaders.Add("X-Veyra-Antiforgery", antiforgery!.Token);

        return client;
    }

    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        builder.UseEnvironment("Production");
        builder.UseSetting("Veyra:Storage:ConnectionString", connectionString);

        // Tests run the alert rules themselves, when their records are in place. The background run is left out: its
        // first pass starts with the host, and on a slow machine it was still running when a test wrote its records
        // and ran the rule, so both opened the same alert (VEY-265). The interval stays long for any host that keeps it.
        builder.UseSetting("Veyra:Alerting:EvaluationInterval", "01:00:00");
        builder.ConfigureTestServices(collection =>
        {
            foreach (var hosted in collection
                .Where(service =>
                    service.ServiceType == typeof(IHostedService)
                    && service.ImplementationType?.Name == "AlertEvaluation")
                .ToList())
            {
                collection.Remove(hosted);
            }
        });

        // A search group that runs out of its 150 ms answers with what it has, marked partial (ADR 0022). Tests check
        // what a search finds, not how fast a busy test machine answers a cold application, so their groups never run
        // out. How the search behaves when they do, and how fast its reads are, have tests of their own.
        builder.ConfigureTestServices(collection => collection.AddSingleton(new SearchBudget(_searchBudget)));

        if (services is not null)
        {
            builder.ConfigureTestServices(services);
        }

        foreach (var (key, value) in settings)
        {
            builder.UseSetting(key, value);
        }
    }

    private sealed record AntiforgeryResponse(string Token);
}
