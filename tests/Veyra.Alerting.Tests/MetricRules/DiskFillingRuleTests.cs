using Veyra.Alerting.MetricRules;
using Veyra.Core.Alerts;

namespace Veyra.Alerting.Tests.MetricRules;

public class DiskFillingRuleTests
{
    private readonly DiskFillingOptions _options = new();

    [Theory]
    [InlineData(60.0, null)]
    [InlineData(14.1, null)]
    [InlineData(14.0, AlertSeverity.Advice)]
    [InlineData(9.0, AlertSeverity.Advice)]
    [InlineData(3.0, AlertSeverity.Warning)]
    [InlineData(1.0, AlertSeverity.Critical)]
    [InlineData(0.5, AlertSeverity.Critical)]
    public void Evaluate_WithoutAnOpenAlert_RaisesFromTheThresholds(double days, AlertSeverity? expected)
    {
        Assert.Equal(expected, DiskFillingRule.Evaluate(days, null, _options));
    }

    [Theory]
    [InlineData(20.0, AlertSeverity.Advice)]
    [InlineData(21.0, AlertSeverity.Advice)]
    [InlineData(21.1, null)]
    public void Evaluate_OpenAdvice_ClearsBeyond21Days(double days, AlertSeverity? expected)
    {
        Assert.Equal(expected, DiskFillingRule.Evaluate(days, AlertSeverity.Advice, _options));
    }

    [Theory]
    [InlineData(4.5, AlertSeverity.Warning)]
    [InlineData(4.6, AlertSeverity.Advice)]
    public void Evaluate_OpenWarning_EasesBeyondHalfAgainItsThreshold(double days, AlertSeverity expected)
    {
        Assert.Equal(expected, DiskFillingRule.Evaluate(days, AlertSeverity.Warning, _options));
    }

    [Theory]
    [InlineData(1.5, AlertSeverity.Critical)]
    [InlineData(1.6, AlertSeverity.Warning)]
    public void Evaluate_OpenCritical_EasesBeyondHalfAgainItsThreshold(double days, AlertSeverity expected)
    {
        Assert.Equal(expected, DiskFillingRule.Evaluate(days, AlertSeverity.Critical, _options));
    }

    [Fact]
    public void Evaluate_DiskNotFilling_Clears()
    {
        Assert.Null(DiskFillingRule.Evaluate(null, AlertSeverity.Critical, _options));
    }
}
