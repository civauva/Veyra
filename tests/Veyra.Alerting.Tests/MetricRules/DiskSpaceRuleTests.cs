using Veyra.Alerting.MetricRules;
using Veyra.Core.Alerts;

namespace Veyra.Alerting.Tests.MetricRules;

public class DiskSpaceRuleTests
{
    private readonly DiskSpaceOptions _options = new();

    [Theory]
    [InlineData(0.5, null)]
    [InlineData(0.8999, null)]
    [InlineData(0.90, AlertSeverity.Warning)]
    [InlineData(0.94, AlertSeverity.Warning)]
    [InlineData(0.95, AlertSeverity.Critical)]
    [InlineData(1.0, AlertSeverity.Critical)]
    public void Evaluate_WithoutAnOpenAlert_RaisesFromTheThresholds(double ratio, AlertSeverity? expected)
    {
        Assert.Equal(expected, DiskSpaceRule.Evaluate(ratio, null, _options));
    }

    [Theory]
    [InlineData(0.86, AlertSeverity.Warning)]
    [InlineData(0.8501, AlertSeverity.Warning)]
    [InlineData(0.8499, null)]
    public void Evaluate_OpenWarning_ClearsFivePointsBelowTheThreshold(double ratio, AlertSeverity? expected)
    {
        Assert.Equal(expected, DiskSpaceRule.Evaluate(ratio, AlertSeverity.Warning, _options));
    }

    [Theory]
    [InlineData(0.91, AlertSeverity.Critical)]
    [InlineData(0.8999, AlertSeverity.Warning)]
    public void Evaluate_OpenCritical_EasesFivePointsBelowItsThreshold(double ratio, AlertSeverity expected)
    {
        Assert.Equal(expected, DiskSpaceRule.Evaluate(ratio, AlertSeverity.Critical, _options));
    }

    [Fact]
    public void ThresholdFor_ReturnsTheConfiguredShare()
    {
        Assert.Equal(0.90, DiskSpaceRule.ThresholdFor(AlertSeverity.Warning, _options));
        Assert.Equal(0.95, DiskSpaceRule.ThresholdFor(AlertSeverity.Critical, _options));
    }
}
