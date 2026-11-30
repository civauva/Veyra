using Veyra.Core.Telemetry;

namespace Veyra.Core.Flow;

/// <summary>
/// One sender as the receiver saw it: a service with an OpenTelemetry SDK, a Collector's host, or a browser app,
/// named by the resource that produced its records.
/// </summary>
/// <param name="Kind">
/// <c>sdk</c> when the resource names an OpenTelemetry SDK (<c>telemetry.sdk.name</c>), <c>browser</c> for the
/// browser endpoint, and <c>collector</c> otherwise. Whether a Collector is a Veyra agent is told by its key.
/// </param>
/// <param name="Name">The service's name, or the Collector's host.</param>
/// <param name="Key">The ingestion key, or browser app, it last sent with.</param>
/// <param name="Signals">The signals it sent.</param>
/// <param name="PerSecond">Records accepted per second over the last 10 seconds.</param>
/// <param name="RecordsLastTenMinutes">Records accepted in the last 10 minutes, to rank senders.</param>
/// <param name="RefusedLastMinute">Requests refused in the last minute because a queue was full.</param>
/// <param name="LastSeen">When it last sent.</param>
public sealed record SenderFlow(
    string Kind,
    string Name,
    Guid? Key,
    IReadOnlyList<IngestSignal> Signals,
    double PerSecond,
    long RecordsLastTenMinutes,
    long RefusedLastMinute,
    DateTimeOffset LastSeen);
