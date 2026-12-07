namespace Veyra.Core.Topology;

/// <summary>
/// That a service's spans named a host (ADR 0068), kept per environment, service, and host when spans are stored, so
/// the map can frame a service that sends no metrics on the machine it runs on.
/// </summary>
/// <param name="Environment">The environment its spans name, or <see langword="null"/> when they name none.</param>
/// <param name="Service">The service's name.</param>
/// <param name="Host">The host its spans' <c>host.name</c> named.</param>
/// <param name="LastSeen">The minute its spans last named that host.</param>
public sealed record ServiceHost(string? Environment, string Service, string Host, DateTimeOffset LastSeen);
