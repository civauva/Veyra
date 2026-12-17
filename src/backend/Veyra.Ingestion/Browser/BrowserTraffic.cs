using System.Collections.Concurrent;
using Veyra.Core.Telemetry;

namespace Veyra.Ingestion.Browser;

/// <summary>
/// Counts, per browser app and minute, the records Veyra took and refused (ADR 0038), for the last hour on Settings →
/// Browser apps. In memory: a restart starts the counts again.
/// </summary>
/// <remarks>Only apps with a valid key are counted, so the memory grows with the number of apps.</remarks>
/// <param name="clock">The clock for the minutes.</param>
internal sealed class BrowserTraffic(TimeProvider clock) : IBrowserTraffic
{
    private const int _minutes = 60;

    // A refused origin is whatever a sender wrote; only this much of it is kept.
    private const int _maxOriginLength = 200;

    private readonly ConcurrentDictionary<Guid, Minutes> _apps = new();

    /// <summary>Counts records queued for storage.</summary>
    /// <param name="appId">The app.</param>
    /// <param name="records">How many.</param>
    /// <param name="origin">The site they came from, when known.</param>
    public void Taken(Guid appId, int records, string? origin = null)
    {
        var minutes = Add(appId, records, 0, 0);

        lock (minutes.Gate)
        {
            minutes.TakenAt = clock.GetUtcNow();
            minutes.TakenOrigin = Short(origin);
        }
    }

    /// <summary>Counts records refused because their site is not the app's.</summary>
    /// <param name="appId">The app.</param>
    /// <param name="records">How many.</param>
    /// <param name="origin">The site they came from, as the browser said it.</param>
    public void RefusedByOrigin(Guid appId, int records, string? origin = null)
    {
        var minutes = Add(appId, 0, records, 0);

        lock (minutes.Gate)
        {
            minutes.RefusedAt = clock.GetUtcNow();
            minutes.RefusedOrigin = Short(origin);
        }
    }

    /// <summary>Counts records refused because the visitor or the app was over its limit.</summary>
    /// <param name="appId">The app.</param>
    /// <param name="records">How many.</param>
    public void RefusedByLimit(Guid appId, int records) => Add(appId, 0, 0, records);

    /// <inheritdoc/>
    public BrowserTrafficSeen LastSeen(Guid appId)
    {
        if (!_apps.TryGetValue(appId, out var minutes))
        {
            return BrowserTrafficSeen.Never;
        }

        lock (minutes.Gate)
        {
            return new BrowserTrafficSeen(minutes.TakenAt, minutes.TakenOrigin, minutes.RefusedAt, minutes.RefusedOrigin);
        }
    }

    /// <inheritdoc/>
    public BrowserTrafficCounts LastHour(Guid appId)
    {
        if (!_apps.TryGetValue(appId, out var minutes))
        {
            return BrowserTrafficCounts.None;
        }

        var now = Minute();

        lock (minutes.Gate)
        {
            long taken = 0;
            long origin = 0;
            long limit = 0;

            foreach (var bucket in minutes.Buckets)
            {
                if (bucket is not null && now - bucket.Minute < _minutes)
                {
                    taken += bucket.Taken;
                    origin += bucket.RefusedByOrigin;
                    limit += bucket.RefusedByLimit;
                }
            }

            return new BrowserTrafficCounts(taken, origin, limit);
        }
    }

    private Minutes Add(Guid appId, int taken, int origin, int limit)
    {
        var now = Minute();
        var minutes = _apps.GetOrAdd(appId, _ => new Minutes());

        lock (minutes.Gate)
        {
            var slot = (int)(now % _minutes);
            var bucket = minutes.Buckets[slot];

            if (bucket is null || bucket.Minute != now)
            {
                bucket = new Bucket(now);
                minutes.Buckets[slot] = bucket;
            }

            bucket.Taken += taken;
            bucket.RefusedByOrigin += origin;
            bucket.RefusedByLimit += limit;
        }

        return minutes;
    }

    private static string? Short(string? origin) =>
        string.IsNullOrEmpty(origin) ? null : origin.Length <= _maxOriginLength ? origin : origin[.._maxOriginLength];

    // Minutes since the Unix epoch.
    private long Minute() => clock.GetUtcNow().ToUnixTimeSeconds() / 60;

    private sealed class Minutes
    {
        public Lock Gate { get; } = new();

        public Bucket?[] Buckets { get; } = new Bucket?[_minutes];

        public DateTimeOffset? TakenAt { get; set; }

        public string? TakenOrigin { get; set; }

        public DateTimeOffset? RefusedAt { get; set; }

        public string? RefusedOrigin { get; set; }
    }

    private sealed class Bucket(long minute)
    {
        public long Minute { get; } = minute;

        public long Taken { get; set; }

        public long RefusedByOrigin { get; set; }

        public long RefusedByLimit { get; set; }
    }
}
