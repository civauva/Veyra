using Microsoft.AspNetCore.DataProtection;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Time.Testing;
using Npgsql;
using Veyra.Agents.Agents;
using Veyra.Agents.Enrollment;
using Veyra.Agents.PostgresServers;
using Veyra.Agents.SqlServers;
using Veyra.Core.Agents;
using Veyra.Core.Telemetry;
using Veyra.Testing;

namespace Veyra.Agents.Tests.Agents;

/// <summary>What the not-reporting rule reads of the database servers agents read (VEY-249).</summary>
[Collection(PostgresGroup.Name)]
public class DatabaseServerStatusesTests(PostgresFixture postgres)
{
    private readonly FakeTimeProvider _clock = new(new DateTimeOffset(2026, 12, 15, 10, 47, 0, TimeSpan.Zero));

    private readonly EphemeralDataProtectionProvider _protection = new();

    private readonly FakeMonitoringHistory _history = new();

    private readonly FakeLogSearch _logs = new();

    private readonly FakeMetricSearch _metrics = new();

    [Fact]
    public async Task ListAsync_ServerItsAgentCannotReach_SaysUnreachableWithTheErrorAndTheAgent()
    {
        await using var database = await AgentsDatabase.CreateAsync(postgres);
        await SeedAgentAsync(database, _clock.GetUtcNow().AddSeconds(-20));
        var server = await AddServerAsync(database);
        _clock.Advance(TimeSpan.FromMinutes(1));
        _logs.AddReaderError(
            $"sqlserver/{server.Id:N}",
            "unable to open tcp connection with host 'sql01.corp.local:1433': dial tcp: connection refused",
            _clock.GetUtcNow().AddSeconds(-10));

        var status = Assert.Single(await Statuses(database).ListAsync(default));

        Assert.Equal(TelemetryBlock.Database(SqlServerSignals.SqlServerEngine, "sql01"), status.Block);
        Assert.Equal(DatabaseServerReach.Unreachable, status.Reach);
        Assert.Contains("connection refused", status.Detail, StringComparison.Ordinal);
        Assert.Equal(("Built in", "veyra-agent"), (status.AgentName, status.AgentHost));
        Assert.Equal(server.ChangedAt, status.AddedAt);
    }

    [Fact]
    public async Task ListAsync_AgentStoppedConnecting_SaysAgentOfflineWithWhenItWasLastSeen()
    {
        await using var database = await AgentsDatabase.CreateAsync(postgres);
        var seen = _clock.GetUtcNow().AddMinutes(-7);
        await SeedAgentAsync(database, seen);
        await AddServerAsync(database);

        var status = Assert.Single(await Statuses(database).ListAsync(default));

        Assert.Equal((DatabaseServerReach.AgentOffline, (DateTimeOffset?)seen), (status.Reach, status.AgentLastSeenAt));
    }

    [Fact]
    public async Task ListAsync_NoServers_IsEmpty()
    {
        await using var database = await AgentsDatabase.CreateAsync(postgres);

        Assert.Empty(await Statuses(database).ListAsync(default));
    }

    private static async Task SeedAgentAsync(NpgsqlDataSource database, DateTimeOffset lastSeen)
    {
        var agent = AgentsDatabase.BuiltIn() with
        {
            Report = AgentReport.None with
            {
                Version = "0.140.1",
                HostName = "veyra-agent",
                Healthy = true,
                ConfigState = AgentConfigState.Applied,
                LastSeenAt = lastSeen,
                StartedAt = lastSeen.AddHours(-3),
            },
        };
        var store = new AgentStore(database);
        await store.InsertAsync(agent, default);
        await store.SaveReportAsync(agent.Id, agent.Report, default);
    }

    private async Task<SqlServer> AddServerAsync(NpgsqlDataSource database) =>
        await Servers(database).AddAsync(
            new SqlServerInput(
                "sql01",
                "sql01.corp.local",
                1433,
                "production",
                null,
                "veyra_monitor",
                "Server-Horse-1",
                SqlServerEncryption.Required),
            FakeMonitoringHistory.Admin,
            default);

    private SqlServerService Servers(NpgsqlDataSource database) =>
        new(
            new SqlServerStore(database),
            new AgentStore(database),
            new SqlServerPasswordProtector(_protection),
            _clock,
            _history,
            NullLogger<SqlServerService>.Instance);

    private DatabaseServerStatuses Statuses(NpgsqlDataSource database)
    {
        var overview = new AgentsOverview(
            new AgentStore(database),
            Servers(database),
            new PostgresServerService(
                new PostgresServerStore(database),
                new AgentStore(database),
                new PostgresPasswordProtector(_protection),
                _clock,
                _history,
                NullLogger<PostgresServerService>.Instance),
            new SqlServerSignals(_logs, _metrics),
            new EnrollmentStore(database),
            _clock);

        return new DatabaseServerStatuses(overview, new AgentStore(database));
    }
}
