using Veyra.Alerting.MetricRules;
using Veyra.Core.Alerts;

namespace Veyra.Alerting.Tests.MetricRules;

public class PostgresRuleTests
{
    private static readonly DatabaseConnectionsOptions _connections = new();
    private static readonly DatabaseWraparoundOptions _wraparound = new();

    [Theory]
    [InlineData(0.50, null, null)]
    [InlineData(0.80, null, AlertSeverity.Warning)]
    [InlineData(0.92, null, AlertSeverity.Critical)]
    [InlineData(0.76, AlertSeverity.Warning, AlertSeverity.Warning)]
    [InlineData(0.74, AlertSeverity.Warning, null)]
    [InlineData(0.86, AlertSeverity.Critical, AlertSeverity.Critical)]
    [InlineData(0.84, AlertSeverity.Critical, AlertSeverity.Warning)]
    public void Connections_RaisesAtItsLevelsAndClearsFivePointsBelow(
        double ratio,
        AlertSeverity? current,
        AlertSeverity? expected)
    {
        Assert.Equal(expected, DatabaseConnectionsRule.Evaluate(ratio, current, _connections));
    }

    [Theory]
    [InlineData(0.30, null, null)]
    [InlineData(0.50, null, AlertSeverity.Warning)]
    [InlineData(0.75, null, AlertSeverity.Critical)]
    [InlineData(0.46, AlertSeverity.Warning, AlertSeverity.Warning)]
    [InlineData(0.44, AlertSeverity.Warning, null)]
    [InlineData(0.71, AlertSeverity.Critical, AlertSeverity.Critical)]
    [InlineData(0.60, AlertSeverity.Critical, AlertSeverity.Warning)]
    [InlineData(0.02, AlertSeverity.Critical, null)]
    public void Wraparound_RaisesAtItsLevelsAndClearsBelowItsClearLevel(
        double ratio,
        AlertSeverity? current,
        AlertSeverity? expected)
    {
        Assert.Equal(expected, DatabaseWraparoundRule.Evaluate(ratio, current, _wraparound));
    }

    [Fact]
    public void ThresholdFor_EachSeverity_IsItsLevel()
    {
        Assert.Equal(
            (0.80, 0.90, 0.50, 0.75),
            (
                DatabaseConnectionsRule.ThresholdFor(AlertSeverity.Warning, _connections),
                DatabaseConnectionsRule.ThresholdFor(AlertSeverity.Critical, _connections),
                DatabaseWraparoundRule.ThresholdFor(AlertSeverity.Warning, _wraparound),
                DatabaseWraparoundRule.ThresholdFor(AlertSeverity.Critical, _wraparound)));
    }
}
