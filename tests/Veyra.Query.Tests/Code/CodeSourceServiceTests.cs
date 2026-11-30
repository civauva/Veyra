using Microsoft.AspNetCore.DataProtection;
using Microsoft.Extensions.Time.Testing;
using Npgsql;
using Veyra.Query.Code;
using Veyra.Testing;

namespace Veyra.Query.Tests.Code;

/// <summary>Code sources are kept in the query schema, one a service, their tokens encrypted (ADR 0034).</summary>
[Collection(PostgresGroup.Name)]
public class CodeSourceServiceTests(PostgresFixture postgres)
{
    private readonly EphemeralDataProtectionProvider _keys = new();

    private readonly FakeTimeProvider _clock = new(new DateTimeOffset(2026, 11, 30, 9, 0, 0, TimeSpan.Zero));

    [Fact]
    public async Task AddAsync_Token_IsStoredEncrypted()
    {
        await using var database = await CreateAsync();
        var service = Service(database);

        var added = await service.AddAsync(Input() with { Token = "ghp_secret" }, default);

        var stored = await new CodeSourceStore(database).FindAsync(added.Id, default);
        Assert.NotNull(stored!.TokenProtected);
        Assert.DoesNotContain("ghp_secret", stored.TokenProtected, StringComparison.Ordinal);
        Assert.Equal("ghp_secret", new CodeTokenProtector(_keys).Unprotect(stored.TokenProtected));
        Assert.Equal(_clock.GetUtcNow(), stored.CreatedAt);
    }

    [Fact]
    public async Task AddAsync_SameServiceInOtherCase_Conflicts()
    {
        await using var database = await CreateAsync();
        var service = Service(database);
        await service.AddAsync(Input(), default);

        await Assert.ThrowsAsync<CodeConflictException>(
            () => service.AddAsync(Input() with { Service = "SHOP-API" }, default));
    }

    [Fact]
    public async Task UpdateAsync_TokenLeftOut_KeepsTheStoredOne_AndEmptyRemovesIt()
    {
        await using var database = await CreateAsync();
        var service = Service(database);
        var added = await service.AddAsync(Input() with { Token = "ghp_secret" }, default);

        var kept = await service.UpdateAsync(added.Id, Input() with { Branch = "develop", Token = null }, default);
        var removed = await service.UpdateAsync(added.Id, Input() with { Token = "" }, default);

        Assert.Equal("develop", kept!.Branch);
        Assert.Equal(added.TokenProtected, kept.TokenProtected);
        Assert.Null(removed!.TokenProtected);
    }

    [Fact]
    public async Task UpdateAndRemove_UnknownId_FindNothing()
    {
        await using var database = await CreateAsync();
        var service = Service(database);

        Assert.Null(await service.UpdateAsync(Guid.NewGuid(), Input(), default));
        Assert.False(await service.RemoveAsync(Guid.NewGuid(), default));
    }

    [Fact]
    public async Task RemoveAsync_Known_RemovesIt()
    {
        await using var database = await CreateAsync();
        var service = Service(database);
        var added = await service.AddAsync(Input(), default);

        Assert.True(await service.RemoveAsync(added.Id, default));
        Assert.Empty(await service.ListAsync(default));
    }

    [Theory]
    [InlineData("", CodeProvider.GitHub, null, "shop/api", "main")]
    [InlineData("shop-api", CodeProvider.GitHub, null, "shop", "main")]
    [InlineData("shop-api", CodeProvider.GitHub, null, "shop/../api", "main")]
    [InlineData("shop-api", CodeProvider.AzureDevOps, null, "contoso/api", "main")]
    [InlineData("shop-api", CodeProvider.Bitbucket, "https://bb.example.com", "a/b/c", "main")]
    [InlineData("shop-api", CodeProvider.GitHub, null, "shop/api", "main branch")]
    [InlineData("shop-api", CodeProvider.GitHub, "ftp://git.example.com", "shop/api", "main")]
    [InlineData("shop-api", CodeProvider.GitHub, "https://user:pass@git.example.com", "shop/api", "main")]
    public async Task AddAsync_BrokenRule_IsRefusedWithAReason(
        string name,
        CodeProvider provider,
        string? server,
        string repository,
        string branch)
    {
        await using var database = await CreateAsync();

        var error = await Assert.ThrowsAsync<CodeValidationException>(
            () => Service(database).AddAsync(
                Input() with
                {
                    Service = name,
                    Provider = provider,
                    ServerUrl = server,
                    Repository = repository,
                    Branch = branch,
                },
                default));

        Assert.False(string.IsNullOrWhiteSpace(error.Message));
    }

    [Fact]
    public async Task AddAsync_RepositoryFolderThatClimbs_IsRefused()
    {
        await using var database = await CreateAsync();

        await Assert.ThrowsAsync<CodeValidationException>(
            () => Service(database).AddAsync(Input() with { RepositoryFolder = "../other" }, default));
    }

    private CodeSourceService Service(NpgsqlDataSource database) =>
        new(new CodeSourceStore(database), new CodeTokenProtector(_keys), _clock);

    private Task<NpgsqlDataSource> CreateAsync() => postgres.CreateMigratedDatabaseAsync(new QueryMigrations());

    private static CodeSourceInput Input() =>
        new(
            Service: "shop-api",
            Provider: CodeProvider.GitHub,
            ServerUrl: null,
            Repository: "shop/api",
            Branch: "main",
            TracePrefix: "D:\\Build\\",
            RepositoryFolder: "",
            Token: null);
}
