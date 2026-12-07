using Veyra.Alerting.Advice;
using Veyra.Core.Alerts;
using Veyra.Core.Jobs;
using Veyra.Core.Telemetry;
using Veyra.Core.Things;
using Veyra.Core.Uptime;

namespace Veyra.Alerting.Tests.Advice;

/// <summary>Which thing a row of the Advice list belongs to, and which rows a thing has (ADR 0058, ADR 0067).</summary>
public class AdviceThingsTests
{
    private static readonly CheckHealth _check = new(
        Guid.Parse("0b7e3c7e-0000-4000-8000-000000000001"),
        "production",
        "Shop home page",
        "http",
        "https://shop.example.com",
        UptimeState.Up,
        null,
        null,
        null);

    [Fact]
    public void JobRules_AreTheRulesThingsCallAJobs()
    {
        Assert.All(AdviceThings.JobRules, rule => Assert.True(ThingAreas.IsJobRule(rule)));
    }

    [Theory]
    [InlineData("service", "production", AlertBlockKind.Service, "shop-api", null, "service:production:shop-api")]
    [InlineData("host", "production", AlertBlockKind.Host, "web-01", null, "host::web-01")]
    [InlineData(
        "database",
        null,
        AlertBlockKind.Database,
        "microsoft.sql_server sql-01",
        null,
        "database::microsoft.sql_server sql-01")]
    [InlineData("container", null, AlertBlockKind.Container, "shop", "web-01", "container::web-01/shop")]
    [InlineData("container", null, AlertBlockKind.Container, "shop", null, "container::shop")]
    public void Of_Block_IsNamedAsItsPageNamesIt(
        string kind,
        string? environment,
        AlertBlockKind blockKind,
        string block,
        string? part,
        string expected)
    {
        var (id, _) = AdviceThings.Of(kind, environment, blockKind, block, part, null, []);

        Assert.Equal(expected, id.ToString());
    }

    [Fact]
    public void Of_Check_IsNamedByItsId()
    {
        var (id, name) = AdviceThings.Of(
            ThingKinds.Check,
            "production",
            AlertBlockKind.Check,
            "Shop home page",
            null,
            null,
            [_check]);

        Assert.Equal(($"check:production:{_check.Id}", "Shop home page"), (id.ToString(), name));
    }

    [Fact]
    public void Of_Job_IsNamedByItsJobId_AndResolvesBackToItsAlerts()
    {
        var (id, name) = AdviceThings.Of(
            ThingKinds.Job,
            null,
            AlertBlockKind.Database,
            "microsoft.sql_server sql-01",
            "Nightly",
            AdviceThings.AgentJob,
            []);

        var target = AdviceThings.Resolve(id, []);

        Assert.Equal("Nightly", name);
        Assert.Equal(
            JobIds.Encode(new JobKey(
                JobSource.SqlAgent,
                null,
                TelemetryBlock.Database("microsoft.sql_server", "sql-01"),
                "Nightly")),
            id.Name);
        Assert.Equal(
            new AdviceTarget(
                ThingKinds.Job,
                AlertBlockKind.Database,
                "microsoft.sql_server sql-01",
                null,
                "Nightly",
                AdviceThings.AgentJob),
            target);
    }

    [Fact]
    public void Resolve_ContainerWithItsHost_NamesTheHostAsItsPart()
    {
        Assert.Equal(
            new AdviceTarget(ThingKinds.Container, AlertBlockKind.Container, "shop", null, "web-01", null),
            AdviceThings.Resolve(new ThingId(ThingKinds.Container, "", "web-01/shop"), []));
    }

    [Fact]
    public void Resolve_CheckByItsId_IsItsBlockByName()
    {
        Assert.Equal(
            new AdviceTarget(ThingKinds.Check, AlertBlockKind.Check, "Shop home page", "production", null, null),
            AdviceThings.Resolve(new ThingId(ThingKinds.Check, "", _check.Id.ToString()), [_check]));
    }

    [Theory]
    [InlineData("check", "", "0b7e3c7e-0000-4000-8000-000000000009")]
    [InlineData("check", "", "not-a-guid")]
    [InlineData("check", "staging", "0b7e3c7e-0000-4000-8000-000000000001")]
    [InlineData("job", "", "not-a-job")]
    public void Resolve_NoSuchJobOrCheck_IsNothing(string kind, string environment, string name)
    {
        Assert.Null(AdviceThings.Resolve(new ThingId(kind, environment, name), [_check]));
    }
}
