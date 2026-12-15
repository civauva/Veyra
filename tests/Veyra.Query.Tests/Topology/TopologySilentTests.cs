using Veyra.Core.Alerts;
using Veyra.Core.Metrics;
using Veyra.Core.Telemetry;
using Veyra.Query.Topology;

namespace Veyra.Query.Tests.Topology;

/// <summary>A database server that stopped reporting, as the map and the city draw it (VEY-249).</summary>
public class TopologySilentTests
{
    private static readonly DateTimeOffset _to = new(2026, 12, 15, 10, 47, 0, TimeSpan.Zero);

    private static readonly TelemetryBlock _sql01 = TelemetryBlock.Database("microsoft.sql_server", "sql01");

    private static readonly MetricBlockSeen[] _blocks =
    [
        new(_sql01, "production", "SQLHOST-01", ["SQLHOST-01"], 1, new Dictionary<string, string>(), _to.AddDays(-30), _to.AddMinutes(-7)),
    ];

    [Fact]
    public void Build_ServerWithANotReportingAlert_IsSilentSinceItsLastFigures()
    {
        var map = TopologyLayout.Build([], _blocks, [Alert("not-reporting", 7)], _to.AddHours(-1), _to, null);

        var node = Assert.Single(map.Nodes);
        Assert.Equal(("critical", (DateTimeOffset?)_to.AddMinutes(-7)), (node.State, node.SilentSince));
    }

    [Fact]
    public void Build_ServerWithAnotherAlert_IsNotSilent()
    {
        var map = TopologyLayout.Build([], _blocks, [Alert("db-blocking", 40)], _to.AddHours(-1), _to, null);

        Assert.Null(Assert.Single(map.Nodes).SilentSince);
    }

    private static AlertState Alert(string rule, double value) => new(
        Guid.NewGuid(),
        rule,
        "production",
        AlertSubject.Database(_sql01.Name),
        AlertSeverity.Critical,
        value,
        value,
        5,
        TimeSpan.FromMinutes(5),
        _to.AddMinutes(-2),
        _to,
        null);
}
