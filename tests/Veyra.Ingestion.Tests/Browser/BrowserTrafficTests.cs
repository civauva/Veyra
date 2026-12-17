using Microsoft.Extensions.Time.Testing;
using Veyra.Core.Telemetry;
using Veyra.Ingestion.Browser;

namespace Veyra.Ingestion.Tests.Browser;

/// <summary>
/// What each browser app sent over the last hour (ADR 0038), shown on Settings → Browser apps.
/// </summary>
public class BrowserTrafficTests
{
    private readonly FakeTimeProvider _clock = new(new DateTimeOffset(2026, 11, 30, 12, 0, 0, TimeSpan.Zero));

    [Fact]
    public void LastHour_TakenAndRefused_AreCountedApart()
    {
        var traffic = new BrowserTraffic(_clock);
        var app = Guid.CreateVersion7();

        traffic.Taken(app, 5);
        traffic.RefusedByOrigin(app, 2);
        _clock.Advance(TimeSpan.FromMinutes(10));
        traffic.Taken(app, 3);
        traffic.RefusedByLimit(app, 7);

        Assert.Equal(new BrowserTrafficCounts(8, 2, 7), traffic.LastHour(app));
    }

    [Fact]
    public void LastSeen_KeepsTheNewestTakenAndRefusedSite()
    {
        // ADR 0087: the Add wizard says when the first page arrived, and names the site of a refused one.
        var traffic = new BrowserTraffic(_clock);
        var app = Guid.CreateVersion7();

        traffic.Taken(app, 5, "https://localhost:7074");
        _clock.Advance(TimeSpan.FromSeconds(30));
        traffic.RefusedByOrigin(app, 2, "https://localhost:7080");

        var seen = traffic.LastSeen(app);

        Assert.Equal("https://localhost:7074", seen.TakenOrigin);
        Assert.Equal(_clock.GetUtcNow().AddSeconds(-30), seen.TakenAt);
        Assert.Equal("https://localhost:7080", seen.RefusedOrigin);
        Assert.Equal(_clock.GetUtcNow(), seen.RefusedAt);
    }

    [Fact]
    public void LastSeen_AppThatSentNothing_IsEmpty()
    {
        var traffic = new BrowserTraffic(_clock);

        Assert.Equal(BrowserTrafficSeen.Never, traffic.LastSeen(Guid.CreateVersion7()));
    }

    [Fact]
    public void LastHour_MinutesOlderThanAnHour_AreForgotten()
    {
        var traffic = new BrowserTraffic(_clock);
        var app = Guid.CreateVersion7();
        traffic.Taken(app, 5);

        _clock.Advance(TimeSpan.FromMinutes(61));
        traffic.Taken(app, 1);

        Assert.Equal(new BrowserTrafficCounts(1, 0, 0), traffic.LastHour(app));
    }

    [Fact]
    public void LastHour_AppThatSentNothing_IsZero()
    {
        var traffic = new BrowserTraffic(_clock);

        Assert.Equal(BrowserTrafficCounts.None, traffic.LastHour(Guid.CreateVersion7()));
    }
}
