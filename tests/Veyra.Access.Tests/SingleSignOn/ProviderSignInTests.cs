using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Time.Testing;
using Npgsql;
using Veyra.Access.History;
using Veyra.Access.Sessions;
using Veyra.Access.SingleSignOn;
using Veyra.Access.Teams;
using Veyra.Access.Tests.Teams;
using Veyra.Access.Users;
using Veyra.Core.Security;
using Veyra.Testing;

namespace Veyra.Access.Tests.SingleSignOn;

/// <summary>Signing a person in from what the identity provider vouched for (VEY-13, ADR 0008).</summary>
[Collection(PostgresGroup.Name)]
public class ProviderSignInTests(PostgresFixture postgres)
{
    private const string _issuer = "https://login.microsoftonline.com/tenant/v2.0";

    private readonly FakeTimeProvider _clock = new(new DateTimeOffset(2026, 11, 30, 9, 0, 0, TimeSpan.Zero));

    private readonly AccessOptions _options = new() { SingleSignOn = { Enabled = true } };

    [Fact]
    public async Task SignInAsync_FirstTime_CreatesThePersonWithTheMappedRole()
    {
        await using var database = await CreateAsync();

        var result = await Service(database).SignInAsync(Identity("ana", roles: ["Veyra.Editor"]), Client, default);

        Assert.Null(result.Problem);
        Assert.True(result.Created);
        Assert.Equal(
            ("ana@example.com", "Ana K", VeyraRole.Editor),
            (result.User!.Email, result.User.DisplayName, result.User.Role));
        Assert.Null(result.User.PasswordHash);
        Assert.Equal(result.User.Id, (await new UserStore(database).FindByProviderAsync(_issuer, "ana", default))!.Id);
    }

    [Fact]
    public async Task SignInAsync_Again_FindsThePersonAndFollowsTheirRoleAtTheProvider()
    {
        await using var database = await CreateAsync();
        var service = Service(database);
        var first = await service.SignInAsync(Identity("ana", roles: ["Veyra.Editor"]), Client, default);

        var second = await service.SignInAsync(Identity("ana", roles: ["Veyra.Admin"]), Client, default);

        Assert.False(second.Created);
        Assert.Equal(first.User!.Id, second.User!.Id);
        Assert.Equal(VeyraRole.Admin, second.User.Role);
    }

    [Fact]
    public async Task SignInAsync_NoRoleAndNoDefault_IsRefused()
    {
        await using var database = await CreateAsync();
        _options.SingleSignOn.DefaultRole = "None";

        var result = await Service(database).SignInAsync(Identity("ana", roles: ["Finance"]), Client, default);

        Assert.Equal(("no-role", (AccessUser?)null), (result.Problem, result.User));
    }

    [Fact]
    public async Task SignInAsync_EmailOfALocalAccount_IsRefusedUnlessMatchingByEmailIsOn()
    {
        await using var database = await CreateAsync();
        var local = new AccessUser(
            Guid.CreateVersion7(),
            "ana@example.com",
            "Ana",
            VeyraRole.Admin,
            false,
            "a-password-hash",
            0,
            null,
            _clock.GetUtcNow(),
            null);
        await new UserStore(database).InsertAsync(local, default);

        var refused = await Service(database).SignInAsync(Identity("ana"), Client, default);
        _options.SingleSignOn.MatchByEmail = true;
        var matched = await Service(database).SignInAsync(Identity("ana"), Client, default);

        Assert.Equal("email-taken", refused.Problem);
        Assert.Equal(local.Id, matched.User!.Id);
        Assert.False(matched.Created);
    }

    [Fact]
    public async Task SignInAsync_SwitchedOffPerson_IsRefused()
    {
        await using var database = await CreateAsync();
        var service = Service(database);
        var first = await service.SignInAsync(Identity("ana"), Client, default);
        await new UserStore(database).UpdateAsync(first.User!.Id, null, true, null, default);

        var result = await service.SignInAsync(Identity("ana"), Client, default);

        Assert.Equal("switched-off", result.Problem);
    }

    [Fact]
    public async Task SignInAsync_Off_IsRefused()
    {
        await using var database = await CreateAsync();
        _options.SingleSignOn.Enabled = false;

        Assert.Equal("off", (await Service(database).SignInAsync(Identity("ana"), Client, default)).Problem);
    }

    [Fact]
    public async Task PreviewAsync_NewPerson_SaysWhatWouldHappenAndStoresNothing()
    {
        await using var database = await CreateAsync();
        _options.SingleSignOn.Enabled = false;

        var result = await Service(database).PreviewAsync(Identity("ana", roles: ["Veyra.Admin"]), default);

        Assert.Equal((true, VeyraRole.Admin, (string?)null), (result.Created, result.User!.Role, result.Problem));
        Assert.Null(await new UserStore(database).FindByEmailAsync("ana@example.com", default));
    }

    [Fact]
    public async Task SignInAsync_ProviderNamesATeamsGroup_PutsThePersonInThatTeam()
    {
        await using var database = await CreateAsync();
        var teams = new TeamStore(database);
        var dba = new Team(
            Guid.NewGuid(),
            "DBA",
            null,
            false,
            new Dictionary<AccessArea, AreaLevel> { [AccessArea.Databases] = AreaLevel.View },
            false,
            true,
            false,
            false,
            null,
            null,
            "sg-veyra-dba");
        await teams.InsertAsync(dba, _clock.GetUtcNow(), default);

        var result = await Service(database).SignInAsync(
            Identity("ana", roles: ["Veyra.Viewer"]) with { Groups = ["sg-veyra-dba", "sg-other"] },
            Client,
            default);

        Assert.Equal(["DBA"], (await teams.ForUserAsync(result.User!.Id, default)).Select(team => team.Name));
    }

    private static SignInClient Client => new("192.0.2.10", "test");

    private static ProviderIdentity Identity(string subject, string[]? roles = null) =>
        new(_issuer, subject, $"{subject}@example.com", "Ana K", roles ?? []);

    private ProviderSignIn Service(NpgsqlDataSource database) => new(
        new UserStore(database),
        new SignInEventStore(database),
        new TeamService(
            new TeamStore(database),
            new UserStore(database),
            new AccessCache(new TeamStore(database)),
            new RecordingAuditWriter(),
            _clock),
        new TestOptionsMonitor<AccessOptions>(_options),
        _clock,
        NullLogger<ProviderSignIn>.Instance);

    private Task<NpgsqlDataSource> CreateAsync() => postgres.CreateMigratedDatabaseAsync(new AccessMigrations());
}
