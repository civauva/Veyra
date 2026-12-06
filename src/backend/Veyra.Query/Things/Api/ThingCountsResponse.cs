namespace Veyra.Query.Things.Api;

/// <summary>
/// How many things of each kind the person sees (ADR 0058), for the menu's Inventory. Each count is its list's total
/// without filters; null for a kind whose area the person may not view.
/// </summary>
/// <param name="Services">The services, as <c>GET /api/v1/resources/services</c> counts them.</param>
/// <param name="Databases">The database servers, as <c>GET /api/v1/resources/databases</c> counts them.</param>
/// <param name="Hosts">The hosts, as <c>GET /api/v1/resources/hosts</c> counts them.</param>
/// <param name="Containers">The containers, as <c>GET /api/v1/resources/hosts</c> counts them.</param>
/// <param name="Jobs">The jobs of the last six hours, as <c>GET /api/v1/jobs</c> lists them.</param>
/// <param name="Checks">The uptime checks, as <c>GET /api/v1/uptime/checks</c> lists them.</param>
public sealed record ThingCountsResponse(
    int? Services,
    int? Databases,
    int? Hosts,
    int? Containers,
    int? Jobs,
    int? Checks);
