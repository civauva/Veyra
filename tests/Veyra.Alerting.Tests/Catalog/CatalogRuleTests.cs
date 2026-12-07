using Veyra.Alerting.Alerts;
using Veyra.Alerting.Catalog;
using Veyra.Alerting.MetricRules;
using Veyra.Alerting.Notifications;
using Veyra.Core.Alerts;
using Veyra.Core.Metrics.Health;
using Veyra.Core.Telemetry;

namespace Veyra.Alerting.Tests.Catalog;

/// <summary>
/// Catalog rules judge alike and word themselves from their entry (ADR 0020). These tests prove the judging at the
/// levels, a rule where lower is worse, the levels from settings, and the words of values and headlines.
/// </summary>
public class CatalogRuleTests
{
    private static readonly TelemetryBlock _server = TelemetryBlock.Database("microsoft.sql_server", "sql-prod-01");

    [Theory]
    [InlineData(30, null)]
    [InlineData(60, AlertSeverity.Warning)]
    [InlineData(299, AlertSeverity.Warning)]
    [InlineData(300, AlertSeverity.Critical)]
    public void Judge_HigherIsWorse_RaisesAtEachLevel(double value, AlertSeverity? expected)
    {
        var rule = RuleCatalog.Find("db-head-blocker")!;

        var verdict = MetricRuleEvaluator.Judge(rule, Measure(value), 60, 300);

        Assert.Equal(expected, verdict.Severity);
        Assert.Equal(value, verdict.Value);

        if (expected is not null)
        {
            Assert.Equal(expected == AlertSeverity.Critical ? 300 : 60, verdict.Threshold);
        }
    }

    [Fact]
    public void Judge_LowerIsWorseAndNoWarningLevel_RaisesOnlyTheCriticalBelowIt()
    {
        var rule = RuleCatalog.Find("db-head-blocker")! with { LowerIsWorse = true };

        Assert.Equal(AlertSeverity.Critical, MetricRuleEvaluator.Judge(rule, Measure(5), null, 10).Severity);
        Assert.Null(MetricRuleEvaluator.Judge(rule, Measure(11), null, 10).Severity);
    }

    [Fact]
    public void Judge_FlagOnForOneReadingOfTheHold_OpensNothing()
    {
        // Windows' low-memory flag came on for one reading of the last five minutes, as it did every 11 minutes on
        // PC-DRAZAN-2023 while 12 of 64 GB stayed free (VEY-106).
        var rule = RuleCatalog.Find("db-os-memory-low")!;

        var verdict = MetricRuleEvaluator.Judge(rule, Flag(0, 0, 0, 0, 1), null, 1, holdMinutes: 5);

        Assert.Null(verdict.Severity);
    }

    [Fact]
    public void Judge_FlagHeldThroughTheHold_OpensACriticalOverItsWindow()
    {
        var rule = RuleCatalog.Find("db-os-memory-low")!;

        var verdict = MetricRuleEvaluator.Judge(rule, Flag(0, 1, 1, 1, 1, 1), null, 1, holdMinutes: 5);

        Assert.Equal(AlertSeverity.Critical, verdict.Severity);
        Assert.Equal(TimeSpan.FromMinutes(5), verdict.Window);
    }

    [Fact]
    public void Judge_FlagWithFewerMinutesThanTheHold_OpensNothing()
    {
        var rule = RuleCatalog.Find("db-os-memory-low")!;

        Assert.Null(MetricRuleEvaluator.Judge(rule, Flag(1, 1), null, 1, holdMinutes: 5).Severity);
    }

    [Theory]
    [InlineData(1, AlertSeverity.Critical)]
    [InlineData(0, null)]
    public void Judge_OpenAlert_LastsWhileTheNewestReadingReachesTheLevel(double newest, AlertSeverity? expected)
    {
        var rule = RuleCatalog.Find("db-os-memory-low")!;

        var verdict = MetricRuleEvaluator.Judge(
            rule,
            Flag(1, 1, 1, 0, newest),
            null,
            1,
            holdMinutes: 5,
            current: AlertSeverity.Critical);

        Assert.Equal(expected, verdict.Severity);
    }

    [Fact]
    public void HoldMinutes_LowMemoryHoldsFiveMinutesByDefault_AndSettingsChangeIt()
    {
        var rule = RuleCatalog.Find("db-os-memory-low")!;
        var options = new AlertingOptions();

        Assert.Equal(5, RuleCatalog.HoldMinutes(rule, options));
        Assert.Equal(0, RuleCatalog.HoldMinutes(RuleCatalog.Find("db-head-blocker")!, options));

        options.Catalog[rule.Setting] = new CatalogRuleOptions { HoldMinutes = 10 };

        Assert.Equal(10, RuleCatalog.HoldMinutes(rule, options));
    }

    [Fact]
    public void Levels_SettingsInTheScreensUnit_AreTurnedIntoTheMeasuresUnit()
    {
        var rule = RuleCatalog.Find("db-open-transaction")!;
        var options = new AlertingOptions();

        Assert.Equal((600d, 1800d), RuleCatalog.Levels(rule, options));

        options.Catalog["openTransaction"] = new CatalogRuleOptions { Critical = 45 };

        Assert.Equal((600d, 2700d), RuleCatalog.Levels(rule, options));
        Assert.True(RuleCatalog.Enabled(rule, options));
    }

    [Fact]
    public void CatalogRules_AreAmongTheBuiltInRulesWithTheirSettings()
    {
        Assert.Contains("db-head-blocker", AlertRules.All);
        Assert.Equal(new RuleSettings(null, 60, 300, 60, TimeSpan.Zero), RuleSettings.For("db-head-blocker", new()));
        Assert.Equal(new RuleSettings(null, 0.25, 0.5, 0.25, TimeSpan.Zero), RuleSettings.For("db-tempdb-session", new()));
    }

    [Theory]
    [InlineData("db-head-blocker", 90, "90 s")]
    [InlineData("db-head-blocker", 134, "2 min")]
    [InlineData("db-open-transaction", 2_000, "33 min")]
    [InlineData("db-open-transaction", 5_400, "1 h 30 min")]
    [InlineData("db-tempdb-session", 0.4, "40%")]
    public void Measure_CatalogRule_IsWordedInItsUnit(string rule, double value, string expected)
    {
        Assert.Equal(expected, NotificationMessages.Measure(rule, value));
    }

    [Fact]
    public void Fill_Headline_NamesTheServerAndValue()
    {
        var rule = RuleCatalog.Find("db-head-blocker")!;

        Assert.Equal(
            "SQL Server sql-prod-01: requests have waited 3 min behind another session",
            CatalogWords.Fill(rule.Headline, "SQL Server sql-prod-01", null, CatalogWords.Value(rule, 180)));
    }

    [Fact]
    public void Guidance_EveryCatalogRule_SaysWhatItMeansAndHowToFixIt()
    {
        foreach (var rule in RuleCatalog.All)
        {
            var guidance = RuleGuidance.For(rule.Id);

            Assert.False(string.IsNullOrWhiteSpace(guidance.Meaning), $"{rule.Id} says nothing of what it means");
            Assert.NotEmpty(guidance.Steps);
            Assert.All(guidance.Steps, step => Assert.False(string.IsNullOrWhiteSpace(step.Text), rule.Id));

            // Screens fill in only the server and the part; any other brace would be shown as it is.
            var words = string.Join(" ", guidance.Steps.SelectMany(step => new[] { step.Text, step.Script ?? "" }));
            var left = words
                .Replace("{server}", "", StringComparison.Ordinal)
                .Replace("{part}", "", StringComparison.Ordinal);
            Assert.DoesNotContain('{', left);
        }
    }

    [Fact]
    public void Guidance_IntegrityCheckAge_GivesTheCheckToRunOnTheDatabase()
    {
        var steps = RuleGuidance.For("db-checkdb-age").Steps;

        Assert.Contains(steps, step => step.Script?.Contains("DBCC CHECKDB (N'{part}')", StringComparison.Ordinal) == true);
    }

    private static DatabaseMeasure Measure(double value) =>
        new(_server, "production", "head-blocker-seconds", null, value);

    // The flag's last minutes, oldest first; the newest is the measure's value.
    private static DatabaseMeasure Flag(params double[] minutes) =>
        new(_server, "production", "os-memory-low", null, minutes[^1]) { Minutes = minutes };
}
