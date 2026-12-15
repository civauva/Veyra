using Microsoft.Extensions.Time.Testing;
using Veyra.Core.Security;
using Veyra.Ingestion.Browser;

namespace Veyra.Ingestion.Tests.Browser;

/// <summary>
/// The per-visitor and per-app limits of browser apps (ADR 0038): records a minute, refused whole when over.
/// </summary>
public class BrowserLimiterTests
{
    private readonly FakeTimeProvider _clock = new(new DateTimeOffset(2026, 11, 30, 12, 0, 15, TimeSpan.Zero));

    [Fact]
    public void TryTake_WithinBothLimits_TakesTheRecords()
    {
        var limiter = new BrowserLimiter(_clock);

        Assert.True(limiter.TryTake(App(visitor: 10, app: 100), "10.0.0.1", 10, out _));
    }

    [Fact]
    public void TryTake_OverTheVisitorLimit_IsRefusedForThatVisitorOnly()
    {
        var limiter = new BrowserLimiter(_clock);
        var app = App(visitor: 10, app: 100);
        limiter.TryTake(app, "10.0.0.1", 8, out _);

        Assert.False(limiter.TryTake(app, "10.0.0.1", 3, out var retryAfter));
        Assert.Equal(TimeSpan.FromSeconds(45), retryAfter);
        Assert.True(limiter.TryTake(app, "10.0.0.2", 3, out _));
    }

    [Fact]
    public void TryTake_RefusedRequest_TakesNothing()
    {
        var limiter = new BrowserLimiter(_clock);
        var app = App(visitor: 10, app: 100);
        limiter.TryTake(app, "10.0.0.1", 8, out _);
        limiter.TryTake(app, "10.0.0.1", 5, out _);

        Assert.True(limiter.TryTake(app, "10.0.0.1", 2, out _));
    }

    [Fact]
    public void TryTake_OverTheAppLimit_IsRefusedForEveryVisitor()
    {
        var limiter = new BrowserLimiter(_clock);
        var app = App(visitor: 50, app: 60);
        limiter.TryTake(app, "10.0.0.1", 50, out _);

        Assert.False(limiter.TryTake(app, "10.0.0.2", 11, out _));
        Assert.True(limiter.TryTake(app, "10.0.0.2", 10, out _));
    }

    [Fact]
    public void TryTake_NextMinute_StartsAgain()
    {
        var limiter = new BrowserLimiter(_clock);
        var app = App(visitor: 10, app: 100);
        limiter.TryTake(app, "10.0.0.1", 10, out _);

        _clock.Advance(TimeSpan.FromSeconds(45));

        Assert.True(limiter.TryTake(app, "10.0.0.1", 10, out _));
    }

    [Fact]
    public void TryTake_OtherApp_HasItsOwnLimits()
    {
        var limiter = new BrowserLimiter(_clock);
        limiter.TryTake(App(visitor: 10, app: 10), "10.0.0.1", 10, out _);

        Assert.True(limiter.TryTake(App(visitor: 10, app: 10), "10.0.0.1", 10, out _));
    }

    [Fact]
    public void TryTake_OneAppFullOfVisitors_LeavesRoomForAnotherAppsVisitors()
    {
        var limiter = new BrowserLimiter(_clock);
        var busy = App(visitor: 10, app: int.MaxValue);
        var quiet = App(visitor: 10, app: 100);

        for (var index = 0; index < BrowserLimiter.MaxVisitorsPerApp; index++)
        {
            limiter.TryTake(busy, $"10.{index >> 16 & 255}.{index >> 8 & 255}.{index & 255}", 1, out _);
        }

        Assert.False(limiter.TryTake(busy, "192.168.0.1", 1, out _));
        Assert.True(limiter.TryTake(quiet, "192.168.0.1", 1, out _));
    }

    [Fact]
    public void TryTake_IPv6AddressesOfOneNetwork_CountAsOneVisitor()
    {
        var limiter = new BrowserLimiter(_clock);
        var app = App(visitor: 10, app: 100);
        limiter.TryTake(app, "2001:db8:1:2::1", 8, out _);

        Assert.False(limiter.TryTake(app, "2001:db8:1:2:ffff::9", 3, out _));
        Assert.True(limiter.TryTake(app, "2001:db8:1:3::1", 3, out _));
    }

    private static BrowserAppCheck App(int visitor, int app) =>
        new(Guid.CreateVersion7(), "web", "production", ["https://app.example.com"], visitor, app);
}
