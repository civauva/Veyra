using Veyra.Alerting.Alerts;
using Veyra.Alerting.Catalog;
using Veyra.Alerting.Routing;
using Veyra.Core.Alerts;

namespace Veyra.Alerting.Tests.Routing;

/// <summary>The area each alert belongs to, for channels that take only some areas (ADR 0065).</summary>
public class AlertAreasTests
{
    /// <summary>Every built-in rule that is not a catalog rule, on the kind of block its alerts are about.</summary>
    public static TheoryData<string, AlertBlockKind, AlertArea> BuiltInRules { get; } = new()
    {
        { AlertRules.ErrorRate, AlertBlockKind.Service, AlertArea.Services },
        { AlertRules.LatencyP95, AlertBlockKind.Service, AlertArea.Services },
        { AlertRules.NPlusOne, AlertBlockKind.Service, AlertArea.Services },
        { AlertRules.NewIssue, AlertBlockKind.Service, AlertArea.Services },
        { AlertRules.DiskSpace, AlertBlockKind.Host, AlertArea.Hosts },
        { AlertRules.DiskFilling, AlertBlockKind.Host, AlertArea.Hosts },
        { AlertRules.ContainerRestarts, AlertBlockKind.Container, AlertArea.Containers },
        { AlertRules.ContainerMemory, AlertBlockKind.Container, AlertArea.Containers },
        { AlertRules.AgentLoss, AlertBlockKind.Host, AlertArea.Veyra },
        { AlertRules.AgentOutdated, AlertBlockKind.Host, AlertArea.Veyra },
        { AlertRules.NotReporting, AlertBlockKind.Host, AlertArea.Hosts },
        { AlertRules.NotReporting, AlertBlockKind.Database, AlertArea.Databases },
        { AlertRules.UptimeDown, AlertBlockKind.Check, AlertArea.Uptime },
        { AlertRules.CertificateExpiry, AlertBlockKind.Check, AlertArea.Uptime },
        { AlertRules.JobFailed, AlertBlockKind.Service, AlertArea.Jobs },
        { AlertRules.DatabaseBlocking, AlertBlockKind.Database, AlertArea.Databases },
        { AlertRules.DatabaseDeadlocks, AlertBlockKind.Database, AlertArea.Databases },
        { AlertRules.DatabaseLongQuery, AlertBlockKind.Database, AlertArea.Databases },
        { AlertRules.DatabaseBackupAge, AlertBlockKind.Database, AlertArea.Databases },
        { AlertRules.DatabaseAgentJob, AlertBlockKind.Database, AlertArea.Jobs },
        { AlertRules.DatabaseConnections, AlertBlockKind.Database, AlertArea.Databases },
        { AlertRules.DatabaseWraparound, AlertBlockKind.Database, AlertArea.Databases },
    };

    [Theory]
    [MemberData(nameof(BuiltInRules))]
    public void Of_BuiltInRule_IsItsArea(string rule, AlertBlockKind kind, AlertArea expected)
    {
        Assert.Equal(expected, AlertAreas.Of(rule, kind));
    }

    [Fact]
    public void BuiltInRules_CoverEveryRuleOutsideTheCatalog()
    {
        var tested = BuiltInRules.Select(row => (string)row[0]).ToHashSet();
        var untested = AlertRules.All
            .Except(RuleCatalog.All.Select(rule => rule.Id))
            .Where(rule => !tested.Contains(rule))
            .ToList();

        Assert.Empty(untested);
    }

    [Fact]
    public void Of_CatalogRules_AreDatabasesExceptTheSqlAgentJobs()
    {
        var jobs = new[] { "db-agent-job", "db-job-overrun", "db-job-late" };

        foreach (var rule in RuleCatalog.All)
        {
            var expected = jobs.Contains(rule.Id) ? AlertArea.Jobs : AlertArea.Databases;

            Assert.Equal(expected, AlertAreas.Of(rule.Id, AlertBlockKind.Database));
        }
    }

    [Theory]
    [InlineData(AlertBlockKind.Service, AlertArea.Services)]
    [InlineData(AlertBlockKind.Host, AlertArea.Hosts)]
    [InlineData(AlertBlockKind.Database, AlertArea.Databases)]
    [InlineData(AlertBlockKind.Container, AlertArea.Containers)]
    [InlineData(AlertBlockKind.Check, AlertArea.Uptime)]
    public void Of_RuleNotKnown_IsTheAreaOfItsBlockKind(AlertBlockKind kind, AlertArea expected)
    {
        Assert.Equal(expected, AlertAreas.Of("some-future-rule", kind));
    }

    [Theory]
    [InlineData("Databases", AlertArea.Databases)]
    [InlineData("hosts", AlertArea.Hosts)]
    [InlineData("VEYRA", AlertArea.Veyra)]
    public void TryParse_AreaName_IgnoresCase(string name, AlertArea expected)
    {
        Assert.True(AlertAreas.TryParse(name, out var area));
        Assert.Equal(expected, area);
    }

    [Theory]
    [InlineData("Network")]
    [InlineData("")]
    [InlineData("3")]
    public void TryParse_NotAnArea_IsRefused(string name)
    {
        Assert.False(AlertAreas.TryParse(name, out _));
    }
}
