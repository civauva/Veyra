using Microsoft.Extensions.Time.Testing;
using Npgsql;
using Veyra.Core.Alerts;
using Veyra.Query.Things;
using Veyra.Testing;

namespace Veyra.Query.Tests.Things;

/// <summary>A display name is a label on a thing, one per thing, never a rename (ADR 0072).</summary>
[Collection(PostgresGroup.Name)]
public class DisplayNameServiceTests(PostgresFixture postgres)
{
    private readonly FakeTimeProvider _clock = new(new DateTimeOffset(2026, 12, 8, 9, 0, 0, TimeSpan.Zero));

    [Fact]
    public async Task SetAsync_NewName_IsListedWithWhoAndWhen()
    {
        await using var database = await CreateAsync();
        var service = Service(database);

        await service.SetAsync(
            AlertBlockKind.Database,
            "microsoft.sql_server sql-prod-01",
            " Orders database ",
            "ana@x",
            default);

        var listed = Assert.Single(await service.ListAsync(default));
        Assert.Equal(AlertBlockKind.Database, listed.Kind);
        Assert.Equal("microsoft.sql_server sql-prod-01", listed.Name);
        Assert.Equal("Orders database", listed.DisplayName);
        Assert.Equal("ana@x", listed.ChangedBy);
        Assert.Equal(_clock.GetUtcNow(), listed.ChangedAt);
    }

    [Fact]
    public async Task SetAsync_Again_ReplacesTheName_AndSaysWhatItWas()
    {
        await using var database = await CreateAsync();
        var service = Service(database);
        await service.SetAsync(AlertBlockKind.Host, "ip-10-0-4-21", "Payments host", "ana@x", default);

        var change = await service.SetAsync(AlertBlockKind.Host, "ip-10-0-4-21", "Payments host 1", "ana@x", default);

        Assert.Equal("Payments host", change.Before);
        Assert.Equal("Payments host 1", Assert.Single(await service.ListAsync(default)).DisplayName);
    }

    [Fact]
    public async Task SetAsync_Empty_ClearsIt()
    {
        await using var database = await CreateAsync();
        var service = Service(database);
        await service.SetAsync(AlertBlockKind.Service, "orders-api", "Orders", "ana@x", default);

        var change = await service.SetAsync(AlertBlockKind.Service, "orders-api", "  ", "ana@x", default);

        Assert.Equal("Orders", change.Before);
        Assert.Null(change.After);
        Assert.Empty(await service.ListAsync(default));
    }

    [Fact]
    public async Task SetAsync_SameNameInOtherKinds_AreDifferentThings()
    {
        await using var database = await CreateAsync();
        var service = Service(database);

        await service.SetAsync(AlertBlockKind.Service, "web-01", "Web service", "ana@x", default);
        await service.SetAsync(AlertBlockKind.Host, "web-01", "Web machine", "ana@x", default);

        Assert.Equal(2, (await service.ListAsync(default)).Count);
    }

    [Theory]
    [InlineData(AlertBlockKind.Check, "home page", "Home")]
    [InlineData(AlertBlockKind.Service, "", "Orders")]
    [InlineData(AlertBlockKind.Service, "orders-api", "Orders\nAPI")]
    public async Task SetAsync_ThingOrNameNotAllowed_IsRefused(AlertBlockKind kind, string name, string displayName)
    {
        await using var database = await CreateAsync();

        await Assert.ThrowsAsync<DisplayNameValidationException>(
            () => Service(database).SetAsync(kind, name, displayName, "ana@x", default));
    }

    [Fact]
    public async Task SetAsync_LongerThan100Characters_IsRefused()
    {
        await using var database = await CreateAsync();

        await Assert.ThrowsAsync<DisplayNameValidationException>(
            () => Service(database).SetAsync(AlertBlockKind.Host, "web-01", new string('a', 101), "ana@x", default));
    }

    private DisplayNameService Service(NpgsqlDataSource database) => new(new DisplayNameStore(database), _clock);

    private Task<NpgsqlDataSource> CreateAsync() => postgres.CreateMigratedDatabaseAsync(new QueryMigrations());
}
