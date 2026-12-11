using Npgsql;
using Veyra.Access.Teams;
using Veyra.Core.Security;
using Veyra.Testing;

namespace Veyra.Access.Tests.Teams;

/// <summary>Teams and their members in PostgreSQL (VEY-134, ADR 0047).</summary>
[Collection(PostgresGroup.Name)]
public class TeamStoreTests(PostgresFixture postgres)
{
    private static readonly DateTimeOffset _now = new(2026, 11, 30, 12, 0, 0, TimeSpan.Zero);

    [Fact]
    public async Task ListAsync_FreshDatabase_HasTheBuiltInEveryoneTeamWithTheMonitoringAreas()
    {
        await using var database = await AccessDatabase.CreateAsync(postgres);

        var everyone = Assert.Single(await new TeamStore(database).ListAsync(CancellationToken.None)).Team;

        Assert.Equal((Team.EveryoneId, true, null, null), (everyone.Id, everyone.BuiltIn, everyone.Environments, everyone.Blocks));
        Assert.Equal(AreaLevel.Edit, everyone.Areas[AccessArea.Alerts]);
        Assert.False(everyone.Areas.ContainsKey(AccessArea.Settings));

        // Topology maps became their own area (ADR 0078): whoever viewed the topology keeps viewing its maps.
        Assert.Equal((AreaLevel.View, AreaLevel.View), (everyone.Areas[AccessArea.Topology], everyone.Areas[AccessArea.TopologyMaps]));
        Assert.True(everyone.ShowSqlText);
    }

    [Fact]
    public async Task InsertAsync_ThenUpdate_ReadsBackWhatWasSavedAndRefusesATakenName()
    {
        await using var database = await AccessDatabase.CreateAsync(postgres);
        var store = new TeamStore(database);
        var payments = Payments();

        Assert.True(await store.InsertAsync(payments, _now, CancellationToken.None));
        Assert.False(await store.InsertAsync(payments with { Id = Guid.NewGuid(), Name = "PAYMENTS" }, _now, default));
        Assert.True(await store.UpdateAsync(payments with { Environments = null, SimpleOnly = true }, _now, default));

        var read = await store.FindAsync(payments.Id, CancellationToken.None);
        Assert.NotNull(read);
        Assert.Equal((null, true, "sg-veyra-payments"), (read.Environments, read.SimpleOnly, read.SingleSignOnGroup));
        Assert.Equal(["system:sys-1"], read.Blocks!);
        Assert.Equal(AreaLevel.View, read.Areas[AccessArea.Logs]);
    }

    [Fact]
    public async Task DeleteAsync_BuiltInTeam_StaysAndAnOtherTeamGoes()
    {
        await using var database = await AccessDatabase.CreateAsync(postgres);
        var store = new TeamStore(database);
        await store.InsertAsync(Payments(), _now, CancellationToken.None);

        Assert.False(await store.DeleteAsync(Team.EveryoneId, CancellationToken.None));
        Assert.True(await store.DeleteAsync(Payments().Id, CancellationToken.None));
    }

    [Fact]
    public async Task AddMemberAsync_ThenRemove_ChangesThePersonsTeams()
    {
        await using var database = await AccessDatabase.CreateAsync(postgres);
        var store = new TeamStore(database);
        var marko = await AccessDatabase.SeedAdminAsync(database);
        await store.InsertAsync(Payments(), _now, CancellationToken.None);

        Assert.True(await store.AddMemberAsync(Payments().Id, marko, _now, CancellationToken.None));
        Assert.False(await store.AddMemberAsync(Payments().Id, marko, _now, CancellationToken.None));
        Assert.Equal(["Payments"], (await store.ForUserAsync(marko, CancellationToken.None)).Select(team => team.Name));

        Assert.True(await store.RemoveMemberAsync(Payments().Id, marko, CancellationToken.None));
        Assert.Empty(await store.ForUserAsync(marko, CancellationToken.None));
    }

    [Fact]
    public async Task FollowGroupsAsync_GroupNamedThenNot_JoinsThenLeavesButHandAddedStays()
    {
        await using var database = await AccessDatabase.CreateAsync(postgres);
        var store = new TeamStore(database);
        var marko = await AccessDatabase.SeedAdminAsync(database);
        var dba = Payments() with { Id = Guid.NewGuid(), Name = "DBA", SingleSignOnGroup = "sg-veyra-dba" };
        await store.InsertAsync(Payments(), _now, CancellationToken.None);
        await store.InsertAsync(dba, _now, CancellationToken.None);
        await store.AddMemberAsync(dba.Id, marko, _now, CancellationToken.None);

        var first = await store.FollowGroupsAsync(marko, ["sg-veyra-payments", "sg-veyra-dba"], _now, default);
        var second = await store.FollowGroupsAsync(marko, [], _now, CancellationToken.None);

        Assert.Equal(["Payments"], first.Joined);
        Assert.Equal(["Payments"], second.Left);
        Assert.Equal(["DBA"], (await store.ForUserAsync(marko, CancellationToken.None)).Select(team => team.Name));
    }

    private static Team Payments() => new(
        new Guid("11111111-1111-1111-1111-111111111111"),
        "Payments",
        "Payments and billing on-call",
        false,
        new Dictionary<AccessArea, AreaLevel> { [AccessArea.Logs] = AreaLevel.View },
        false,
        false,
        true,
        false,
        ["production"],
        ["system:sys-1"],
        "sg-veyra-payments");
}
