using Veyra.Alerting.Alerts;
using Veyra.Alerting.Catalog;
using Veyra.Core.Things;

namespace Veyra.Alerting.Tests.Catalog;

/// <summary>
/// A database server's page (ADR 0058) lights the same areas as the server screen's (VEY-62), with that screen's
/// databases area split into backups and storage. Core cannot see the catalog, so this keeps the two in step.
/// </summary>
public class ThingAreasInStepTests
{
    // A database's own rules are on Backups or Storage, which show each database; the Server tab shows the instance
    // and never lists them, so one filed there lights a count the tab cannot explain (VEY-234).
    private static readonly string[] _databasesSplit = ["backups", "storage"];

    [Fact]
    public void AreaOf_EveryDatabaseRule_MatchesTheServerScreensArea()
    {
        var rules = AlertRules.All.Where(rule => rule.StartsWith("db-", StringComparison.Ordinal)).ToList();

        Assert.NotEmpty(rules);
        Assert.All(rules, rule =>
        {
            var screen = RuleAreas.Of(rule);
            var page = ThingAreas.AreaOf(ThingKinds.Database, "microsoft.sql_server", rule);

            if (screen == "databases")
            {
                Assert.Contains(page, _databasesSplit);
            }
            else
            {
                Assert.Equal(screen, page);
            }
        });
    }

    [Theory]
    [InlineData(AlertRules.JobFailed)]
    [InlineData(AlertRules.DatabaseAgentJob)]
    [InlineData("db-job-overrun")]
    [InlineData("db-job-late")]
    public void IsJobRule_RuleAboutAJobsRuns_IsAKnownRuleThatLightsTheJobsRuns(string rule)
    {
        Assert.Contains(rule, AlertRules.All);
        Assert.True(ThingAreas.IsJobRule(rule));
        Assert.Equal("runs", ThingAreas.AreaOf(ThingKinds.Job, null, rule));
    }
}
