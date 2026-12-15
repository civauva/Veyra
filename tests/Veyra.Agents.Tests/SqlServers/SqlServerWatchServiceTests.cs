using System.Security.Claims;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Time.Testing;
using Npgsql;
using Veyra.Agents.Agents;
using Veyra.Agents.Integrations;
using Veyra.Agents.SqlServers;
using Veyra.Core.Security;
using Veyra.Core.Settings;
using Veyra.Testing;

namespace Veyra.Agents.Tests.SqlServers;

[Collection(PostgresGroup.Name)]
public class SqlServerWatchServiceTests(PostgresFixture postgres)
{
    private const string _name = "sql-prod-01";

    private readonly FakeTimeProvider _clock = new(new DateTimeOffset(2026, 12, 15, 9, 0, 0, TimeSpan.Zero));

    private readonly FakeMonitoringHistory _history = new();

    private readonly ClaimsPrincipal _by = FakeMonitoringHistory.Admin;

    [Fact]
    public async Task StartAsync_AServer_WatchesItForTenMinutesAndItsAgentReadsItFaster()
    {
        await using var database = await AgentsDatabase.CreateAsync(postgres);
        var (agent, servers) = await SeedAsync(database);
        var watches = Watches(database);

        var view = await watches.StartAsync(_name, ReadScope.Everything, _by, CancellationToken.None);

        Assert.NotNull(view?.Watch);
        Assert.Equal(_clock.GetUtcNow().AddMinutes(10), view.Watch.Until);
        Assert.Equal("Lena Adler", view.Watch.StartedBy);
        Assert.True(Assert.Single(await servers.TargetsAsync(agent.Id, CancellationToken.None)).Watched);
        var (change, _) = Assert.Single(_history.Changes);
        Assert.Equal(["watch"], change.Fields);
        Assert.Equal(_name, change.Name);
    }

    [Fact]
    public async Task TargetsAsync_TheWatchEnded_ReadsAtTheUsualIntervalAgain()
    {
        await using var database = await AgentsDatabase.CreateAsync(postgres);
        var (agent, servers) = await SeedAsync(database);
        await Watches(database).StartAsync(_name, ReadScope.Everything, _by, CancellationToken.None);

        _clock.Advance(TimeSpan.FromMinutes(10));

        Assert.False(Assert.Single(await servers.TargetsAsync(agent.Id, CancellationToken.None)).Watched);
        Assert.Null((await Watches(database).FindAsync(_name, ReadScope.Everything, CancellationToken.None))?.Watch);
    }

    [Fact]
    public async Task StartAsync_AWatchRuns_ExtendsItFromNow()
    {
        await using var database = await AgentsDatabase.CreateAsync(postgres);
        await SeedAsync(database);
        var watches = Watches(database);
        await watches.StartAsync(_name, ReadScope.Everything, _by, CancellationToken.None);
        _clock.Advance(TimeSpan.FromMinutes(7));

        var view = await watches.StartAsync(_name, ReadScope.Everything, _by, CancellationToken.None);

        Assert.Equal(_clock.GetUtcNow().AddMinutes(10), view?.Watch?.Until);
    }

    [Fact]
    public async Task StopAsync_AWatchRuns_EndsItAtOnce()
    {
        await using var database = await AgentsDatabase.CreateAsync(postgres);
        var (agent, servers) = await SeedAsync(database);
        var watches = Watches(database);
        await watches.StartAsync(_name, ReadScope.Everything, _by, CancellationToken.None);

        var view = await watches.StopAsync(_name, ReadScope.Everything, _by, CancellationToken.None);

        Assert.NotNull(view);
        Assert.Null(view.Watch);
        Assert.False(Assert.Single(await servers.TargetsAsync(agent.Id, CancellationToken.None)).Watched);
        Assert.Equal(2, _history.Changes.Count);
    }

    [Fact]
    public async Task StartAsync_ActivityAndBlockingOff_IsRefused()
    {
        await using var database = await AgentsDatabase.CreateAsync(postgres);
        var (_, servers) = await SeedAsync(database);
        var server = Assert.Single(await servers.ListAsync(CancellationToken.None));
        var off = SqlServerModules.Defaults()
            .Select(choice => choice.Id == "activity" ? choice with { Enabled = false } : choice)
            .ToList();
        await new SqlServerStore(database).UpdateAsync(server with { Modules = off }, null, CancellationToken.None);

        await Assert.ThrowsAsync<AgentsValidationException>(() =>
            Watches(database).StartAsync(_name, ReadScope.Everything, _by, CancellationToken.None));
    }

    [Fact]
    public async Task FindAsync_AServerOutsideTheScope_IsNotFound()
    {
        await using var database = await AgentsDatabase.CreateAsync(postgres);
        await SeedAsync(database);
        var test = new ReadScope(new HashSet<string>(StringComparer.Ordinal) { "test" });

        Assert.Null(await Watches(database).FindAsync(_name, test, CancellationToken.None));
        Assert.Null(await Watches(database).StartAsync(_name, test, _by, CancellationToken.None));
        Assert.Null(await Watches(database).FindAsync("sql-unknown", ReadScope.Everything, CancellationToken.None));
    }

    private SqlServerWatchService Watches(NpgsqlDataSource database) =>
        new(new SqlServerStore(database), new SqlServerWatchStore(database), _history, _clock);

    private async Task<(Agent Agent, SqlServerService Servers)> SeedAsync(NpgsqlDataSource database)
    {
        var agent = AgentsDatabase.BuiltIn();
        await new AgentStore(database).InsertAsync(agent, CancellationToken.None);
        var servers = new SqlServerService(
            new SqlServerStore(database),
            new AgentStore(database),
            new SqlServerPasswordProtector(new EphemeralDataProtectionProvider()),
            _clock,
            new FakeMonitoringHistory(),
            NullLogger<SqlServerService>.Instance,
            new SqlServerWatchStore(database));
        await servers.AddAsync(
            new SqlServerInput(
                Name: _name,
                Address: "10.0.0.5",
                Port: 1433,
                Environment: "production",
                AgentId: null,
                Login: "veyra_monitor",
                Password: "Correct-Horse-7",
                Encryption: SqlServerEncryption.TrustServerCertificate),
            _by,
            CancellationToken.None);

        return (agent, servers);
    }
}
