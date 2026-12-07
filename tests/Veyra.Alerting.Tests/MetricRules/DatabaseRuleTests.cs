using Veyra.Alerting.MetricRules;
using Veyra.Core.Alerts;

namespace Veyra.Alerting.Tests.MetricRules;

public class DatabaseRuleTests
{
    private static readonly DatabaseBlockingOptions _blocking = new();
    private static readonly DatabaseDeadlocksOptions _deadlocks = new();
    private static readonly DatabaseLongQueryOptions _longQuery = new();
    private static readonly DatabaseBackupAgeOptions _backupAge = new();

    [Theory]
    [InlineData(0, 0, null, null)]
    [InlineData(1, 3, null, AlertSeverity.Warning)]
    [InlineData(5, 8, null, AlertSeverity.Critical)]
    [InlineData(0, 2, null, null)]
    [InlineData(0, 2, AlertSeverity.Critical, AlertSeverity.Critical)]
    [InlineData(1, 1, AlertSeverity.Critical, AlertSeverity.Critical)]
    [InlineData(0, 0, AlertSeverity.Warning, null)]
    public void Blocking_LeastRaisesAndAnyBlockedSessionHolds(
        double least,
        double most,
        AlertSeverity? current,
        AlertSeverity? expected)
    {
        Assert.Equal(expected, DatabaseBlockingRule.Evaluate(least, most, current, _blocking));
    }

    [Theory]
    [InlineData(0, 0, null, null)]
    [InlineData(1, 1, null, AlertSeverity.Warning)]
    [InlineData(6, 6, null, AlertSeverity.Warning)]
    [InlineData(0, 1, AlertSeverity.Warning, AlertSeverity.Warning)]
    [InlineData(0, 0, AlertSeverity.Warning, null)]
    [InlineData(0, 3, null, null)]
    public void Deadlocks_FifteenMinutesRaiseAndThirtyMinutesWithoutOneClear(
        double quarter,
        double halfHour,
        AlertSeverity? current,
        AlertSeverity? expected)
    {
        Assert.Equal(expected, DatabaseDeadlocksRule.Evaluate(quarter, halfHour, current, _deadlocks));
    }

    [Theory]
    [InlineData(60, 60, null, null)]
    [InlineData(301, 301, null, AlertSeverity.Advice)]
    [InlineData(1800, 1800, null, AlertSeverity.Warning)]
    [InlineData(0, 1900, AlertSeverity.Warning, AlertSeverity.Warning)]
    [InlineData(0, 400, AlertSeverity.Warning, AlertSeverity.Warning)]
    [InlineData(0, 200, AlertSeverity.Advice, null)]
    public void LongQuery_RaisesFromNowAndHoldsWhileTheLastFiveMinutesReachedAdvice(
        double seconds,
        double recentMax,
        AlertSeverity? current,
        AlertSeverity? expected)
    {
        Assert.Equal(expected, DatabaseLongQueryRule.Evaluate(seconds, recentMax, current, _longQuery));
    }

    [Theory]
    [InlineData(25, null, null)]
    [InlineData(26, null, AlertSeverity.Warning)]
    [InlineData(51, AlertSeverity.Warning, AlertSeverity.Critical)]
    [InlineData(0.2, AlertSeverity.Critical, null)]
    public void BackupAge_ClearsWithANewBackup(double hours, AlertSeverity? current, AlertSeverity? expected)
    {
        Assert.Equal(expected, DatabaseBackupAgeRule.Evaluate(hours * 3600, current, _backupAge));
    }

    [Theory]
    [InlineData("shop", true)]
    [InlineData("Scratch", false)]
    [InlineData("staging_copy", false)]
    public void BackupAge_IgnoredDatabases_AreNotJudged(string database, bool judged)
    {
        var options = new DatabaseBackupAgeOptions { IgnoredDatabases = "scratch, staging_copy" };

        Assert.Equal(judged, DatabaseBackupAgeRule.Judges(database, options));
    }

    [Fact]
    public void AgentJob_FailedRunIsAWarningUntilTheNextRunSucceeds()
    {
        Assert.Equal(AlertSeverity.Warning, DatabaseAgentJobRule.Evaluate(failed: true));
        Assert.Null(DatabaseAgentJobRule.Evaluate(failed: false));
    }
}
