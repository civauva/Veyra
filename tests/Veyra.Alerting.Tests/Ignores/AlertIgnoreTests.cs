using Veyra.Alerting.Alerts;
using Veyra.Alerting.Ignores;
using Veyra.Core.Alerts;

namespace Veyra.Alerting.Tests.Ignores;

public class AlertIgnoreTests
{
    private static readonly DateTimeOffset _noon = new(2026, 11, 27, 12, 0, 0, TimeSpan.Zero);

    [Fact]
    public void Covers_IgnoreOfOnePart_CoversThatPartOnly()
    {
        var ignore = Ignore(AlertSubject.Host("web-01", "/boot"));

        Assert.True(ignore.Covers(AlertRules.DiskSpace, AlertSubject.Host("web-01", "/boot"), _noon));
        Assert.False(ignore.Covers(AlertRules.DiskSpace, AlertSubject.Host("web-01", "/"), _noon));
    }

    [Fact]
    public void Covers_IgnoreOfTheWholeTarget_CoversEveryPart()
    {
        var ignore = Ignore(AlertSubject.Host("web-01"));

        Assert.True(ignore.Covers(AlertRules.DiskSpace, AlertSubject.Host("web-01", "/boot"), _noon));
        Assert.True(ignore.Covers(AlertRules.DiskSpace, AlertSubject.Host("web-01", "/"), _noon));
        Assert.True(ignore.Covers(AlertRules.DiskSpace, AlertSubject.Host("web-01"), _noon));
    }

    [Fact]
    public void Covers_AnotherRuleOrTarget_DoesNotCover()
    {
        var ignore = Ignore(AlertSubject.Host("web-01"));

        Assert.False(ignore.Covers(AlertRules.DiskFilling, AlertSubject.Host("web-01", "/"), _noon));
        Assert.False(ignore.Covers(AlertRules.DiskSpace, AlertSubject.Host("web-02", "/"), _noon));
        Assert.False(ignore.Covers(AlertRules.DiskSpace, AlertSubject.Service("web-01"), _noon));
    }

    [Fact]
    public void Covers_PastItsEnd_DoesNotCover()
    {
        var ignore = Ignore(AlertSubject.Host("web-01")) with { Until = _noon };

        Assert.True(ignore.Covers(AlertRules.DiskSpace, AlertSubject.Host("web-01", "/"), _noon.AddMinutes(-1)));
        Assert.False(ignore.Covers(AlertRules.DiskSpace, AlertSubject.Host("web-01", "/"), _noon));
    }

    private static AlertIgnore Ignore(AlertSubject subject) => new(
        Guid.CreateVersion7(),
        AlertRules.DiskSpace,
        subject.Kind,
        subject.Name,
        subject.Part,
        null,
        _noon.AddHours(-1),
        null,
        "Ana");
}
