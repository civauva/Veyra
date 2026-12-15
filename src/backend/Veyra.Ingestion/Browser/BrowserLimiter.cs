using System.Net;
using System.Net.Sockets;
using Veyra.Core.Security;

namespace Veyra.Ingestion.Browser;

/// <summary>
/// The limits of browser apps (ADR 0038): records a minute per visitor, meaning one client address, and per app.
/// A request over either limit is refused whole, and nothing of it is taken. An IPv6 visitor is its /64 network, the
/// block one home or phone is given, so changing addresses inside it does not make a new visitor (VEY-247).
/// </summary>
/// <remarks>
/// <para>
/// Counts are kept in memory for the current clock minute only, so a restart forgets at most one minute. A new minute
/// starts every count again.
/// </para>
/// <para>
/// Only requests with a valid key reach the limiter, so its memory grows with real visitors, not with random senders.
/// Beyond <see cref="MaxVisitorsPerApp"/> visitors of one app in one minute, that app's new ones are refused until the
/// minute ends. The bound is per app, so one app's flood never locks out another app's visitors (VEY-247).
/// </para>
/// </remarks>
/// <param name="clock">The clock for the minutes.</param>
internal sealed class BrowserLimiter(TimeProvider clock)
{
    /// <summary>The most visitors counted in one minute for one app.</summary>
    public const int MaxVisitorsPerApp = 50_000;

    private readonly Lock _gate = new();

    private readonly Dictionary<Guid, int> _apps = [];

    private readonly Dictionary<Guid, int> _appVisitors = [];

    private readonly Dictionary<(Guid App, string Client), int> _visitors = [];

    private DateTimeOffset _minute;

    /// <summary>Takes a request's records if both limits allow them.</summary>
    /// <param name="app">The app the request's key belongs to, with its limits.</param>
    /// <param name="client">The client address.</param>
    /// <param name="records">The records, spans, or points in the request.</param>
    /// <param name="retryAfter">When refused, how long until the minute ends.</param>
    /// <returns><see langword="true"/> when the records were taken; <see langword="false"/> when refused.</returns>
    public bool TryTake(BrowserAppCheck app, string client, int records, out TimeSpan retryAfter)
    {
        ArgumentNullException.ThrowIfNull(app);
        ArgumentNullException.ThrowIfNull(client);

        var now = clock.GetUtcNow();
        var minute = new DateTimeOffset(now.Year, now.Month, now.Day, now.Hour, now.Minute, 0, TimeSpan.Zero);
        retryAfter = minute.AddMinutes(1) - now;

        lock (_gate)
        {
            if (minute != _minute)
            {
                _minute = minute;
                _apps.Clear();
                _appVisitors.Clear();
                _visitors.Clear();
            }

            var visitor = (app.AppId, Visitor(client));
            _apps.TryGetValue(app.AppId, out var appCount);
            _appVisitors.TryGetValue(app.AppId, out var visitors);
            var known = _visitors.TryGetValue(visitor, out var visitorCount);

            var fits = (known || visitors < MaxVisitorsPerApp)
                && visitorCount + records <= app.VisitorRecordsPerMinute
                && appCount + records <= app.AppRecordsPerMinute;

            if (!fits)
            {
                return false;
            }

            _apps[app.AppId] = appCount + records;
            _visitors[visitor] = visitorCount + records;

            if (!known)
            {
                _appVisitors[app.AppId] = visitors + 1;
            }

            return true;
        }
    }

    /// <summary>The visitor an address stands for: an IPv4 address itself, an IPv6 address its /64 network.</summary>
    private static string Visitor(string client)
    {
        if (!IPAddress.TryParse(client, out var address) || address.AddressFamily != AddressFamily.InterNetworkV6)
        {
            return client;
        }

        if (address.IsIPv4MappedToIPv6)
        {
            return address.MapToIPv4().ToString();
        }

        var bytes = address.GetAddressBytes();
        bytes.AsSpan(8).Clear();

        return new IPAddress(bytes) + "/64";
    }
}
