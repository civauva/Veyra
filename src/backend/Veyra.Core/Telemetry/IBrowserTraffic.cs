namespace Veyra.Core.Telemetry;

/// <summary>
/// What each browser app sent over the last hour (ADR 0038). The Ingestion module counts it in memory; Settings →
/// Browser apps shows it through the Access module.
/// </summary>
public interface IBrowserTraffic
{
    /// <summary>The app's records taken and refused over the last hour.</summary>
    /// <param name="appId">The browser app.</param>
    /// <returns>The counts; zero for an app that sent nothing since Veyra started.</returns>
    BrowserTrafficCounts LastHour(Guid appId);

    /// <summary>When and from which site the app's records were last taken and last refused (ADR 0087).</summary>
    /// <param name="appId">The browser app.</param>
    /// <returns>What was seen; <see cref="BrowserTrafficSeen.Never"/> for an app that sent nothing since Veyra started.</returns>
    BrowserTrafficSeen LastSeen(Guid appId);
}
