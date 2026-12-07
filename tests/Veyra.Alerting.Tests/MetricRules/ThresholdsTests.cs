using Veyra.Alerting.MetricRules;
using Veyra.Core.Alerts;

namespace Veyra.Alerting.Tests.MetricRules;

/// <summary>Up to three thresholds per rule, one per level, with hysteresis (ADR 0061).</summary>
public class ThresholdsTests
{
    [Theory]
    [InlineData(4.0, null)]
    [InlineData(5.0, AlertSeverity.Advice)]
    [InlineData(30.0, AlertSeverity.Warning)]
    [InlineData(60.0, AlertSeverity.Critical)]
    public void Rising_ThreeThresholds_RaisesTheWorstLevelReached(double value, AlertSeverity? expected)
    {
        var level = Thresholds.Rising(value, null, 5, 30, 60, threshold => threshold * 0.8);

        Assert.Equal(expected, level);
    }

    [Fact]
    public void Rising_HeldWarningJustBelowItsThreshold_StaysAWarning()
    {
        var level = Thresholds.Rising(25, AlertSeverity.Warning, 5, 30, 60, threshold => threshold * 0.8);

        Assert.Equal(AlertSeverity.Warning, level);
    }

    [Fact]
    public void Rising_HeldWarningClearlyBelowItsThreshold_EasesToAdvice()
    {
        var level = Thresholds.Rising(20, AlertSeverity.Warning, 5, 30, 60, threshold => threshold * 0.8);

        Assert.Equal(AlertSeverity.Advice, level);
    }

    [Fact]
    public void Rising_NoWarningThreshold_ClimbsFromAdviceStraightToCritical()
    {
        Assert.Equal(
            (AlertSeverity?)AlertSeverity.Advice,
            Thresholds.Rising(30, AlertSeverity.Advice, 5, null, 60, threshold => threshold));
        Assert.Equal(
            (AlertSeverity?)AlertSeverity.Critical,
            Thresholds.Rising(60, AlertSeverity.Advice, 5, null, 60, threshold => threshold));
    }

    [Theory]
    [InlineData(15.0, null)]
    [InlineData(14.0, AlertSeverity.Advice)]
    [InlineData(3.0, AlertSeverity.Warning)]
    [InlineData(1.0, AlertSeverity.Critical)]
    public void Falling_ThreeThresholds_RaisesTheWorstLevelReached(double value, AlertSeverity? expected)
    {
        var level = Thresholds.Falling(value, null, 14, 3, 1, threshold => threshold * 1.5);

        Assert.Equal(expected, level);
    }

    [Fact]
    public void Falling_HeldCriticalJustAboveItsThreshold_StaysCritical()
    {
        var level = Thresholds.Falling(1.4, AlertSeverity.Critical, 14, 3, 1, threshold => threshold * 1.5);

        Assert.Equal(AlertSeverity.Critical, level);
    }
}
