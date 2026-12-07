using Veyra.Alerting.Alerts;

namespace Veyra.Alerting.Tests.Alerts;

public class AlertRulesTests
{
    [Theory]
    [InlineData(AlertRules.DiskFilling)]
    [InlineData(AlertRules.CertificateExpiry)]
    public void LowerIsWorse_RuleCountingDaysLeft_IsTrue(string rule)
    {
        // Fewer days until full, or until a certificate expires, is worse: the peak of such an alert is its lowest.
        Assert.True(AlertRules.LowerIsWorse(rule));
    }

    [Theory]
    [InlineData(AlertRules.DiskSpace)]
    [InlineData(AlertRules.ErrorRate)]
    public void LowerIsWorse_RuleCountingAShareOrRate_IsFalse(string rule)
    {
        Assert.False(AlertRules.LowerIsWorse(rule));
    }
}
