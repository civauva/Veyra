using System.Text;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Time.Testing;
using Npgsql;
using Veyra.Access.Keys;
using Veyra.Testing;

namespace Veyra.Access.Tests.Keys;

/// <summary>
/// Browser apps (ADR 0038): a send key per app and environment, with its allowed sites and limits.
/// </summary>
[Collection(PostgresGroup.Name)]
public class BrowserAppServiceTests(PostgresFixture postgres)
{
    private readonly FakeTimeProvider _clock = new(new DateTimeOffset(2026, 11, 30, 8, 0, 0, TimeSpan.Zero));

    [Fact]
    public async Task CreateAsync_ValidApp_ReturnsABrowserKeyOnceAndStoresOnlyItsHash()
    {
        await using var database = await AccessDatabase.CreateAsync(postgres);
        var admin = await AccessDatabase.SeedAdminAsync(database);

        var created = await Service(database).CreateAsync(Input(), admin, CancellationToken.None);

        Assert.StartsWith("vbk_", created.Secret, StringComparison.Ordinal);
        Assert.StartsWith(created.App.DisplayPrefix, created.Secret, StringComparison.Ordinal);
        Assert.False(await AnyColumnContainsAsync(database, created.Secret));
    }

    [Fact]
    public async Task CreateAsync_SameServiceAndEnvironmentTwice_IsAConflict()
    {
        await using var database = await AccessDatabase.CreateAsync(postgres);
        var admin = await AccessDatabase.SeedAdminAsync(database);
        var service = Service(database);
        await service.CreateAsync(Input(), admin, CancellationToken.None);

        await Assert.ThrowsAsync<AccessConflictException>(
            () => service.CreateAsync(Input() with { Name = "again" }, admin, CancellationToken.None));
    }

    [Fact]
    public async Task ValidateAsync_CreatedKey_ReturnsItsAppServiceEnvironmentSitesAndLimits()
    {
        await using var database = await AccessDatabase.CreateAsync(postgres);
        var admin = await AccessDatabase.SeedAdminAsync(database);
        var keys = Keys(database);
        var created = await Service(database, keys).CreateAsync(Input(), admin, CancellationToken.None);

        var check = await keys.ValidateAsync(created.Secret, CancellationToken.None);

        Assert.NotNull(check);
        Assert.Equal(created.App.Id, check.AppId);
        Assert.Equal("vpower-web", check.Service);
        Assert.Equal("production", check.Environment);
        Assert.Equal(["https://app.example.com"], check.Origins);
        Assert.Equal(600, check.VisitorRecordsPerMinute);
        Assert.Equal(20_000, check.AppRecordsPerMinute);
    }

    [Fact]
    public async Task ValidateAsync_ServerIngestionKey_IsNotABrowserKey()
    {
        await using var database = await AccessDatabase.CreateAsync(postgres);

        var check = await Keys(database).ValidateAsync(IngestionKeyFormat.Generate(), CancellationToken.None);

        Assert.Null(check);
    }

    [Fact]
    public async Task ReplaceKeyAsync_OldKey_StopsAtOnceAndTheNewOneWorks()
    {
        await using var database = await AccessDatabase.CreateAsync(postgres);
        var admin = await AccessDatabase.SeedAdminAsync(database);
        var keys = Keys(database);
        var service = Service(database, keys);
        var created = await service.CreateAsync(Input(), admin, CancellationToken.None);
        await keys.ValidateAsync(created.Secret, CancellationToken.None);

        var replaced = await service.ReplaceKeyAsync(created.App.Id, admin, CancellationToken.None);

        Assert.NotNull(replaced);
        Assert.Null(await keys.ValidateAsync(created.Secret, CancellationToken.None));
        Assert.NotNull(await keys.ValidateAsync(replaced.Secret, CancellationToken.None));
    }

    [Fact]
    public async Task DeleteAsync_App_StopsItsKeyAndItsSitesAtOnce()
    {
        await using var database = await AccessDatabase.CreateAsync(postgres);
        var admin = await AccessDatabase.SeedAdminAsync(database);
        var keys = Keys(database);
        var service = Service(database, keys);
        var created = await service.CreateAsync(Input(), admin, CancellationToken.None);
        Assert.True(await keys.AllowsOriginAsync("https://app.example.com", CancellationToken.None));

        Assert.True(await service.DeleteAsync(created.App.Id, admin, CancellationToken.None));

        Assert.Null(await keys.ValidateAsync(created.Secret, CancellationToken.None));
        Assert.False(await keys.AllowsOriginAsync("https://app.example.com", CancellationToken.None));
    }

    [Fact]
    public async Task UpdateAsync_NewSites_AreAllowedAtOnceAndTheKeyStays()
    {
        await using var database = await AccessDatabase.CreateAsync(postgres);
        var admin = await AccessDatabase.SeedAdminAsync(database);
        var keys = Keys(database);
        var service = Service(database, keys);
        var created = await service.CreateAsync(Input(), admin, CancellationToken.None);
        await keys.AllowsOriginAsync("https://app.example.com", CancellationToken.None);

        var updated = await service.UpdateAsync(
            created.App.Id,
            Input() with { Origins = ["https://staging.example.com"], VisitorRecordsPerMinute = 100 },
            admin,
            CancellationToken.None);

        Assert.NotNull(updated);
        Assert.True(await keys.AllowsOriginAsync("https://staging.example.com", CancellationToken.None));
        Assert.False(await keys.AllowsOriginAsync("https://app.example.com", CancellationToken.None));
        var check = await keys.ValidateAsync(created.Secret, CancellationToken.None);
        Assert.Equal(100, check?.VisitorRecordsPerMinute);
    }

    [Fact]
    public async Task AllowsOriginAsync_OriginNoAppAllows_IsRefused()
    {
        await using var database = await AccessDatabase.CreateAsync(postgres);
        var admin = await AccessDatabase.SeedAdminAsync(database);
        var keys = Keys(database);
        await Service(database, keys).CreateAsync(Input(), admin, CancellationToken.None);

        Assert.False(await keys.AllowsOriginAsync("https://evil.example.net", CancellationToken.None));
        Assert.True(await keys.AllowsOriginAsync("HTTPS://APP.EXAMPLE.COM", CancellationToken.None));
    }

    [Fact]
    public async Task ListAsync_Apps_AreOrderedByServiceThenEnvironment()
    {
        await using var database = await AccessDatabase.CreateAsync(postgres);
        var admin = await AccessDatabase.SeedAdminAsync(database);
        var service = Service(database);
        await service.CreateAsync(Input() with { Service = "shop-web" }, admin, CancellationToken.None);
        await service.CreateAsync(Input() with { Environment = "staging" }, admin, CancellationToken.None);
        await service.CreateAsync(Input(), admin, CancellationToken.None);

        var apps = await service.ListAsync(CancellationToken.None);

        Assert.Equal(
            ["shop-web production", "vpower-web production", "vpower-web staging"],
            apps.Select(app => $"{app.Service} {app.Environment}").Order(StringComparer.Ordinal));
        Assert.Equal("shop-web", apps[0].Service);
        Assert.Equal("staging", apps[2].Environment);
    }

    private static BrowserAppInput Input() => new(
        Name: "VPower 2",
        Service: "vpower-web",
        Environment: "production",
        Origins: ["https://app.example.com"],
        VisitorRecordsPerMinute: 600,
        AppRecordsPerMinute: 20_000);

    private BrowserAppKeys Keys(NpgsqlDataSource database) =>
        new(new BrowserAppStore(database), _clock, new TestOptionsMonitor<AccessOptions>(new AccessOptions()));

    private BrowserAppService Service(NpgsqlDataSource database, BrowserAppKeys? keys = null) =>
        new(
            new BrowserAppStore(database),
            keys ?? Keys(database),
            _clock,
            NullLogger<BrowserAppService>.Instance);

    private static async Task<bool> AnyColumnContainsAsync(NpgsqlDataSource database, string secret)
    {
        await using var command = database.CreateCommand("SELECT browser_app::text FROM access.browser_app");
        await using var reader = await command.ExecuteReaderAsync();
        var text = new StringBuilder();

        while (await reader.ReadAsync())
        {
            text.Append(reader.GetString(0));
        }

        return text.ToString().Contains(secret, StringComparison.Ordinal);
    }
}
