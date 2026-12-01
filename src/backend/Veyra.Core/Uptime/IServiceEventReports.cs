namespace Veyra.Core.Uptime;

/// <summary>
/// Takes the Service Control Manager events agents send (ADR 0049). The Ingestion module hands each one it receives
/// to it instead of storing it as a log; the Uptime module implements it.
/// </summary>
/// <remarks>
/// Ingestion calls it while it answers an OTLP request, so it must not block: an implementation queues the events in a
/// bounded queue and refuses them when it is full, which Ingestion answers as a full queue, and the agent retries.
/// </remarks>
public interface IServiceEventReports
{
    /// <summary>Queues the events of one request.</summary>
    /// <param name="reports">The events, as the agent sent them.</param>
    /// <returns><see langword="false"/> when the queue is full; the sender should retry.</returns>
    bool TryAccept(IReadOnlyList<ServiceEventReport> reports);
}
