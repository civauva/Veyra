using Npgsql;
using Veyra.Access.Teams;
using Veyra.Access.Users;
using Veyra.Core.Alerts;
using Veyra.Core.Security;
using Veyra.Testing;

namespace Veyra.Access.Tests.Users;

/// <summary>People as audiences of their own alert messages (VEY-206, ADR 0065).</summary>
[Collection(PostgresGroup.Name)]
public class PeopleAudiencesTests(PostgresFixture postgres)
{
    private static readonly DateTimeOffset _now = new(2026, 12, 7, 12, 0, 0, TimeSpan.Zero);

    [Fact]
    public async Task FindAsync_ViewerInATeam_GivesTheAccountAndTheTeamsScope()
    {
        await using var database = await AccessDatabase.CreateAsync(postgres);
        var teams = new TeamStore(database);
        var team = await AddTeamAsync(teams, ["production"]);
        var ana = await AddPersonAsync(database, VeyraRole.Viewer, timeZone: "Europe/Berlin");
        await teams.AddMemberAsync(team.Id, ana, _now, CancellationToken.None);

        var audience = await Audiences(database, teams).FindAsync(ana, CancellationToken.None);

        Assert.NotNull(audience);
        Assert.Equal(
            ("ana@example.com", "Ana", "Europe/Berlin", true, true),
            (audience.Email, audience.DisplayName, audience.TimeZone, audience.Enabled, audience.MayViewAlerts));
        Assert.True(audience.Scope.SeesBlock(AlertBlockKind.Service, "production", "orders"));
        Assert.False(audience.Scope.SeesBlock(AlertBlockKind.Service, "staging", "orders"));
    }

    [Fact]
    public async Task FindAsync_PersonInNoTeam_MayNotViewAlertsAndSeesNothing()
    {
        await using var database = await AccessDatabase.CreateAsync(postgres);
        var ana = await AddPersonAsync(database, VeyraRole.Viewer);

        var audience = await Audiences(database, new TeamStore(database)).FindAsync(ana, CancellationToken.None);

        Assert.False(audience!.MayViewAlerts);
        Assert.False(audience.Scope.SeesBlock(AlertBlockKind.Service, "production", "orders"));
    }

    [Fact]
    public async Task FindAsync_Admin_SeesEverything()
    {
        await using var database = await AccessDatabase.CreateAsync(postgres);
        var admin = await AccessDatabase.SeedAdminAsync(database);

        var audience = await Audiences(database, new TeamStore(database)).FindAsync(admin, CancellationToken.None);

        Assert.True(audience!.MayViewAlerts);
        Assert.False(audience.Scope.IsLimited);
    }

    [Fact]
    public async Task FindAsync_DisabledAccount_IsNotEnabled()
    {
        await using var database = await AccessDatabase.CreateAsync(postgres);
        var ana = await AddPersonAsync(database, VeyraRole.Viewer);
        await new UserStore(database).UpdateAsync(ana, null, true, null, CancellationToken.None);

        var audience = await Audiences(database, new TeamStore(database)).FindAsync(ana, CancellationToken.None);

        Assert.False(audience!.Enabled);
    }

    [Fact]
    public async Task FindAsync_UnknownPerson_IsNull()
    {
        await using var database = await AccessDatabase.CreateAsync(postgres);

        Assert.Null(await Audiences(database, new TeamStore(database)).FindAsync(Guid.NewGuid(), default));
    }

    private static PeopleAudiences Audiences(NpgsqlDataSource database, TeamStore teams) =>
        new(new UserStore(database), new AccessCache(teams));

    private static async Task<Team> AddTeamAsync(TeamStore store, IReadOnlyList<string>? environments)
    {
        var team = new Team(
            Guid.CreateVersion7(),
            "Web",
            null,
            false,
            new Dictionary<AccessArea, AreaLevel> { [AccessArea.Alerts] = AreaLevel.View },
            false,
            false,
            false,
            false,
            environments,
            null,
            null);
        await store.InsertAsync(team, _now, CancellationToken.None);

        return team;
    }

    private static async Task<Guid> AddPersonAsync(NpgsqlDataSource database, VeyraRole role, string? timeZone = null)
    {
        var id = Guid.CreateVersion7();

        await using var command = database.CreateCommand(
            """
            INSERT INTO access.user_account (id, email, email_normalized, display_name, role, created_at, time_zone)
            VALUES ($1, 'ana@example.com', 'ana@example.com', 'Ana', $2, now(), $3)
            """);
        command.Parameters.AddWithValue(id);
        command.Parameters.AddWithValue((short)role);
        command.Parameters.AddWithValue(NpgsqlTypes.NpgsqlDbType.Text, (object?)timeZone ?? DBNull.Value);
        await command.ExecuteNonQueryAsync();

        return id;
    }
}
