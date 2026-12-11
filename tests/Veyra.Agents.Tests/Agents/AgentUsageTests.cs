using Microsoft.Extensions.Time.Testing;
using Veyra.Agents.Agents;
using Veyra.Core.Telemetry;

namespace Veyra.Agents.Tests.Agents;

public class AgentUsageTests
{
    private static readonly DateTimeOffset _noon = new(2026, 12, 10, 12, 0, 0, TimeSpan.Zero);

    private static readonly Guid _key = Guid.NewGuid();

    [Fact]
    public void Read_NothingSent_IsNull()
    {
        Assert.Null(new AgentUsage(new FakeTimeProvider(_noon)).Read(_key));
    }

    [Fact]
    public void Read_TwoCpuPoints_GivesTheCoresUsedBetweenThem()
    {
        var usage = new AgentUsage(new FakeTimeProvider(_noon));

        usage.Record(_key, AgentTelemetry.OwnCpuMetric, null, _noon.AddMinutes(-2), 100);
        usage.Record(_key, AgentTelemetry.OwnCpuMetric, null, _noon.AddMinutes(-1), 106);

        Assert.Equal(0.1, usage.Read(_key)!.CpuCores!.Value, 6);
    }

    [Fact]
    public void Read_OneCpuPoint_HasMemoryButNoCpuYet()
    {
        var usage = new AgentUsage(new FakeTimeProvider(_noon));

        usage.Record(_key, AgentTelemetry.OwnCpuMetric, null, _noon.AddMinutes(-1), 100);
        usage.Record(_key, AgentTelemetry.OwnMemoryMetric, null, _noon.AddMinutes(-1), 125_829_120);

        var reading = usage.Read(_key)!;

        Assert.Null(reading.CpuCores);
        Assert.Equal(125_829_120, reading.MemoryBytes);
    }

    [Fact]
    public void Read_CpuTimeFalls_StartsAgainAfterTheCollectorRestarted()
    {
        var usage = new AgentUsage(new FakeTimeProvider(_noon));

        usage.Record(_key, AgentTelemetry.OwnCpuMetric, null, _noon.AddMinutes(-3), 500);
        usage.Record(_key, AgentTelemetry.OwnCpuMetric, null, _noon.AddMinutes(-2), 2);
        usage.Record(_key, AgentTelemetry.OwnCpuMetric, null, _noon.AddMinutes(-1), 5);

        Assert.Equal(0.05, usage.Read(_key)!.CpuCores!.Value, 6);
    }

    [Fact]
    public void Read_CollectorStartedAgain_CountsFromItsNewStartEvenWhenTheTimeGrew()
    {
        // The supervisor restarts the Collector on every new configuration; a young one's CPU time may not fall, so
        // the start it counts from tells the restart, and growth across it is not the CPU it used.
        var usage = new AgentUsage(new FakeTimeProvider(_noon));
        var restarted = _noon.AddSeconds(-90);

        usage.Record(_key, AgentTelemetry.OwnCpuMetric, _noon.AddMinutes(-10), _noon.AddMinutes(-3), 1);
        usage.Record(_key, AgentTelemetry.OwnCpuMetric, restarted, _noon.AddMinutes(-1), 4);
        usage.Record(_key, AgentTelemetry.OwnMemoryMetric, null, _noon.AddMinutes(-1), 1);

        Assert.Null(usage.Read(_key)!.CpuCores);

        usage.Record(_key, AgentTelemetry.OwnCpuMetric, restarted, _noon, 7);

        Assert.Equal(0.05, usage.Read(_key)!.CpuCores!.Value, 6);
    }

    [Fact]
    public void Read_PointArrivesOutOfOrder_IsIgnored()
    {
        var usage = new AgentUsage(new FakeTimeProvider(_noon));

        usage.Record(_key, AgentTelemetry.OwnCpuMetric, null, _noon.AddMinutes(-2), 100);
        usage.Record(_key, AgentTelemetry.OwnCpuMetric, null, _noon.AddMinutes(-1), 106);
        usage.Record(_key, AgentTelemetry.OwnCpuMetric, null, _noon.AddMinutes(-2), 100);

        Assert.Equal(0.1, usage.Read(_key)!.CpuCores!.Value, 6);
    }

    [Fact]
    public void Read_FiguresOlderThanFiveMinutes_AreNotShown()
    {
        var clock = new FakeTimeProvider(_noon);
        var usage = new AgentUsage(clock);

        usage.Record(_key, AgentTelemetry.OwnCpuMetric, null, _noon.AddMinutes(-2), 100);
        usage.Record(_key, AgentTelemetry.OwnCpuMetric, null, _noon.AddMinutes(-1), 106);
        usage.Record(_key, AgentTelemetry.OwnMemoryMetric, null, _noon.AddMinutes(-1), 1);
        clock.Advance(TimeSpan.FromMinutes(5));

        Assert.Null(usage.Read(_key));
    }

    [Fact]
    public void Read_AnotherKey_IsKeptApart()
    {
        var usage = new AgentUsage(new FakeTimeProvider(_noon));

        usage.Record(_key, AgentTelemetry.OwnMemoryMetric, null, _noon, 1);

        Assert.Null(usage.Read(Guid.NewGuid()));
    }
}
