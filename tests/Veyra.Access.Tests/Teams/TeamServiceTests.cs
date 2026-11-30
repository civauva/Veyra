using Microsoft.Extensions.Time.Testing;
using Npgsql;
using Veyra.Access.Teams;
using Veyra.Access.Users;
using Veyra.Core.Audit;
using Veyra.Core.Security;
using Veyra.Testing;

namespace Veyra.Access.Tests.Teams;

/// <summary>Changes to teams: checked, audited, and applied on the next request (VEY-134, ADR 0047).</summary>
[Collection(PostgresGroup.Name)]
public class TeamServiceTests(PostgresFixture postgres)
{
    private readonly FakeTimeProvider _clock = new(new DateTimeOffset(2026, 11, 30, 12, 0, 0, TimeSpan.Zero));

    private readonly RecordingAuditWriter _audit = new();

    [Fact]
    public async Task CreateAsync_ThenSetTeams_AuditsAndChangesThePersonsAccessAtOnce()
    {
        await using var database = await AccessDatabase.CreateAsync(postgres);
        var (service, cache) = Service(database);
        var seeded = await AccessDatabase.SeedAdminAsync(database);
        var marko = (await new UserStore(database).FindByIdAsync(seeded, default))! with { Role = VeyraRole.Editor };
        var before = await cache.ForAsync(marko, CancellationToken.None);

        var payments = await service.CreateAsync(Payments(), "ana@example.com", CancellationToken.None);
        await service.SetTeamsAsync(marko.Id, [payments.Id], "ana@example.com", CancellationToken.None);
        var after = await cache.ForAsync(marko, CancellationToken.None);

        Assert.Equal(AreaLevel.None, before.Level(AccessArea.Alerts));
        Assert.Equal(AreaLevel.Edit, after.Level(AccessArea.Alerts));
        Assert.Equal(
            [VeyraAudit.TeamCreated, VeyraAudit.MemberAdded],
            _audit.Records.Select(record => record.Action));
        Assert.Contains("put admin@example.com in Payments", _audit.Records[1].Body, StringComparison.Ordinal);
    }

    [Fact]
    public async Task UpdateAsync_ChangedAreas_SaysWhatChangedInTheTrail()
    {
        await using var database = await AccessDatabase.CreateAsync(postgres);
        var (service, _) = Service(database);
        var payments = await service.CreateAsync(Payments(), "ana@example.com", CancellationToken.None);

        var changed = payments.Areas.ToDictionary();
        changed[AccessArea.Logs] = AreaLevel.Edit;
        await service.UpdateAsync(payments.Id, payments with { Areas = changed, ShowSqlText = true }, "ana@example.com", default);

        Assert.Equal(
            "ana@example.com changed the team Payments: logs view to edit; SQL statement text shown.",
            _audit.Records[^1].Body);
    }

    [Fact]
    public async Task DeleteAsync_Everyone_IsRefused()
    {
        await using var database = await AccessDatabase.CreateAsync(postgres);
        var (service, _) = Service(database);

        await Assert.ThrowsAsync<TeamProblemException>(
            () => service.DeleteAsync(Team.EveryoneId, "ana@example.com", CancellationToken.None));
    }

    [Fact]
    public async Task CreateAsync_EditOnSettings_IsRefused()
    {
        await using var database = await AccessDatabase.CreateAsync(postgres);
        var (service, _) = Service(database);
        var team = Payments() with { Areas = new Dictionary<AccessArea, AreaLevel> { [AccessArea.Settings] = AreaLevel.Edit } };

        await Assert.ThrowsAsync<TeamProblemException>(
            () => service.CreateAsync(team, "ana@example.com", CancellationToken.None));
    }

    private (TeamService Service, AccessCache Cache) Service(NpgsqlDataSource database)
    {
        var store = new TeamStore(database);
        var cache = new AccessCache(store);

        return (new TeamService(store, new UserStore(database), cache, _audit, _clock), cache);
    }

    private static Team Payments() => new(
        Guid.Empty,
        "Payments",
        null,
        false,
        new Dictionary<AccessArea, AreaLevel> { [AccessArea.Logs] = AreaLevel.View, [AccessArea.Alerts] = AreaLevel.Edit },
        false,
        false,
        true,
        false,
        ["production"],
        null,
        null);
}
