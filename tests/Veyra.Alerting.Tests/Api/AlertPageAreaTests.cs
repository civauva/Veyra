using Veyra.Alerting.Alerts;
using Veyra.Alerting.Api;
using Veyra.Core.Alerts;

namespace Veyra.Alerting.Tests.Api;

/// <summary>
/// Every listed alert says which area of its thing's page it belongs to (VEY-201), so a page shows the alerts an area's
/// count covers without mapping rules in the browser.
/// </summary>
public class AlertPageAreaTests
{
    private static readonly DateTimeOffset _noon = new(2026, 12, 6, 12, 0, 0, TimeSpan.Zero);

    [Theory]
    [InlineData("latency-p95", "routes")]
    [InlineData("error-rate", "routes")]
    [InlineData("container-restarts", "now")]
    public void Of_ServiceAlert_NamesTheAreaOfTheServicePage(string rule, string area)
    {
        Assert.Equal(area, Item(rule, AlertSubject.Service("orders")).PageArea);
    }

    [Fact]
    public void Of_HostDiskAlert_BelongsToResources()
    {
        Assert.Equal("resources", Item("disk-space", AlertSubject.Host("web-01", "/var")).PageArea);
    }

    [Fact]
    public void Of_SqlServerBackupAlert_BelongsToBackups()
    {
        var alert = Item("db-backup-age", AlertSubject.Database("microsoft.sql_server sql-prod-01", "orders"));

        Assert.Equal("backups", alert.PageArea);
    }

    [Fact]
    public void Of_PostgresAlert_BelongsToNow()
    {
        var alert = Item("db-wraparound", AlertSubject.Database("postgresql pg-main", "orders"));

        Assert.Equal("now", alert.PageArea);
    }

    private static AlertListItemResponse Item(string rule, AlertSubject subject) =>
        AlertListItemResponse.Of(new AlertListEntry(
            new AlertState(
                Guid.CreateVersion7(),
                rule,
                "production",
                subject,
                AlertSeverity.Caution,
                1,
                1,
                1,
                TimeSpan.FromMinutes(5),
                _noon,
                _noon,
                null),
            AlertSeverity.Caution,
            null));
}
