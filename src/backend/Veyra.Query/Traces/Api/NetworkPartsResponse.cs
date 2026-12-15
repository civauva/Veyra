namespace Veyra.Query.Traces.Api;

/// <summary>
/// What a browser measured of its calls' network (ADR 0086), from the resource timing its fetch spans carry as events.
/// A browser exposes it for its own site, and for another only when that site sends <c>Timing-Allow-Origin</c>.
/// </summary>
/// <param name="DnsMs">Looking up the host's address.</param>
/// <param name="ConnectMs">Opening the connection, TLS included.</param>
/// <param name="TlsMs">The TLS handshake, part of connecting.</param>
public sealed record NetworkPartsResponse(double DnsMs, double ConnectMs, double TlsMs);
