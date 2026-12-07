using Veyra.Alerting.ErrorRates;
using Veyra.Core.Alerts;

namespace Veyra.Alerting.Tests.ErrorRates;

public class ErrorRateRuleTests
{
    private static readonly ErrorRateOptions _options = new();

    [Theory]
    [InlineData(100, 0)]
    [InlineData(100, 0.9)]
    public void Evaluate_LowRatioWithoutAlert_OpensNothing(long total, double percent)
    {
        Assert.Null(ErrorRateRule.Evaluate(total, Errors(total, percent), current: null, _options));
    }

    [Fact]
    public void Evaluate_AtWarningThreshold_OpensWarning()
    {
        Assert.Equal(AlertSeverity.Warning, ErrorRateRule.Evaluate(100, 1, current: null, _options));
    }

    [Fact]
    public void Evaluate_AtCriticalThreshold_OpensCritical()
    {
        Assert.Equal(AlertSeverity.Critical, ErrorRateRule.Evaluate(100, 5, current: null, _options));
    }

    [Fact]
    public void Evaluate_FewerRecordsThanMinimum_OpensNothing()
    {
        // 10 errors out of 19 is 53 %, but 19 records are too few to judge.
        Assert.Null(ErrorRateRule.Evaluate(19, 10, current: null, _options));
    }

    [Theory]
    [InlineData(AlertSeverity.Warning)]
    [InlineData(AlertSeverity.Critical)]
    public void Evaluate_FewerRecordsThanMinimum_KeepsOpenAlert(AlertSeverity current)
    {
        Assert.Equal(current, ErrorRateRule.Evaluate(5, 0, current, _options));
    }

    [Fact]
    public void Evaluate_CriticalAboveHalfItsThreshold_StaysCritical()
    {
        // 3 % is below the 5 % critical threshold, but not below half of it, so the alert does not flicker.
        Assert.Equal(AlertSeverity.Critical, ErrorRateRule.Evaluate(100, 3, AlertSeverity.Critical, _options));
    }

    [Fact]
    public void Evaluate_CriticalBelowHalfItsThreshold_FallsToWarning()
    {
        Assert.Equal(AlertSeverity.Warning, ErrorRateRule.Evaluate(1000, 20, AlertSeverity.Critical, _options));
    }

    [Fact]
    public void Evaluate_WarningAboveHalfItsThreshold_StaysWarning()
    {
        Assert.Equal(AlertSeverity.Warning, ErrorRateRule.Evaluate(1000, 6, AlertSeverity.Warning, _options));
    }

    [Theory]
    [InlineData(AlertSeverity.Warning)]
    [InlineData(AlertSeverity.Critical)]
    public void Evaluate_BelowHalfTheWarningThreshold_Resolves(AlertSeverity current)
    {
        Assert.Null(ErrorRateRule.Evaluate(1000, 4, current, _options));
    }

    [Fact]
    public void Evaluate_WarningReachingCriticalThreshold_RisesToCritical()
    {
        Assert.Equal(AlertSeverity.Critical, ErrorRateRule.Evaluate(100, 6, AlertSeverity.Warning, _options));
    }

    [Fact]
    public void Evaluate_CustomThresholds_AreUsed()
    {
        var strict = new ErrorRateOptions { WarningRatio = 0.001, CriticalRatio = 0.01, MinimumRecords = 1 };

        Assert.Equal(AlertSeverity.Critical, ErrorRateRule.Evaluate(100, 1, current: null, strict));
    }

    [Fact]
    public void ThresholdFor_ReturnsTheSeveritysRatio()
    {
        Assert.Equal(0.01, ErrorRateRule.ThresholdFor(AlertSeverity.Warning, _options));
        Assert.Equal(0.05, ErrorRateRule.ThresholdFor(AlertSeverity.Critical, _options));
    }

    private static long Errors(long total, double percent) => (long)(total * percent / 100);
}
