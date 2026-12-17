using Veyra.Core.Telemetry;

namespace Veyra.Access.Keys;

/// <summary>
/// Stands in for the Ingestion module's counts of browser traffic when the Access module runs without it, as in its
/// own tests: every app sent nothing.
/// </summary>
internal sealed class NoBrowserTraffic : IBrowserTraffic
{
    /// <inheritdoc/>
    public BrowserTrafficCounts LastHour(Guid appId) => BrowserTrafficCounts.None;

    /// <inheritdoc/>
    public BrowserTrafficSeen LastSeen(Guid appId) => BrowserTrafficSeen.Never;
}
