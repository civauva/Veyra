using Veyra.Core.Metrics;
using Veyra.Core.Security;

namespace Veyra.Query.Metrics;

/// <summary>
/// What the Metrics overview lists (VEY-67): the server applies it before reading, so a match is found however many
/// series there are.
/// </summary>
/// <param name="Search">
/// Text a card's name must hold, in any case: a host, service, container, or the server of a database; null or blank
/// for every card.
/// </param>
/// <param name="Environment">
/// The environment chosen in the top bar, or null for all. Hosts, database servers, and containers that name no
/// environment belong to every one; services must name it.
/// </param>
/// <param name="Visible">
/// The environments the person sees (ADR 0047), or null for every one. Cards outside them, and cards that name no
/// environment, are never listed for a person who does not see every environment.
/// </param>
/// <param name="Blocks">
/// The blocks the person sees within those environments (ADR 0047), or null for every one; only their cards are listed.
/// </param>
/// <param name="Service">
/// Only this service's series, by its exact name, as Explore's `service:` keeps to it (ADR 0058); null for every one.
/// </param>
/// <param name="Host">
/// Only the series of this host, by its exact name, as Explore's `host:` keeps to it (ADR 0058); null for every one.
/// </param>
internal sealed record MetricsOverviewFilter(
    string? Search,
    string? Environment,
    IReadOnlyList<string>? Visible = null,
    VisibleBlocks? Blocks = null,
    string? Service = null,
    string? Host = null)
{
    /// <summary>Every card of every environment.</summary>
    public static MetricsOverviewFilter None { get; } = new(null, null);

    /// <summary>The search without its surrounding spaces, or null when it is blank.</summary>
    public string? Needle => string.IsNullOrWhiteSpace(Search) ? null : Search.Trim();

    /// <summary>The environment, or null when it is blank.</summary>
    public string? Chosen => string.IsNullOrWhiteSpace(Environment) ? null : Environment.Trim();

    /// <summary>Whether it leaves any card out.</summary>
    public bool Filters => Needle is not null || Chosen is not null || Limited || Kept(Service) is not null
        || Kept(Host) is not null;

    /// <summary>Whether the person sees only some environments or blocks (ADR 0047).</summary>
    public bool Limited => Visible is not null || Blocks is not null;

    /// <summary>Whether a card's name holds the search.</summary>
    /// <param name="name">The card's name.</param>
    /// <returns>True when it does, or when there is no search.</returns>
    public bool Matches(string name) =>
        Needle is null || name.Contains(Needle, StringComparison.OrdinalIgnoreCase);

    /// <summary>Whether a service card is the service Explore keeps to.</summary>
    /// <param name="name">The card's service name.</param>
    /// <returns>True when it is, or when no service is kept to.</returns>
    public bool IsService(string name) => Kept(Service) is not { } service || name == service;

    /// <summary>Whether a host card is the host Explore keeps to.</summary>
    /// <param name="name">The card's host name.</param>
    /// <returns>True when it is, or when no host is kept to.</returns>
    public bool IsHost(string name) => Kept(Host) is not { } host || name == host;

    /// <summary>Whether a card belongs to the chosen environment.</summary>
    /// <param name="environment">The environment the card's metrics name, if any.</param>
    /// <param name="everywhereWithout">
    /// True for hosts, database servers, and containers, which belong to every environment when they name none.
    /// </param>
    /// <returns>True when it does, or when no environment is chosen, and the person sees it.</returns>
    public bool Holds(string? environment, bool everywhereWithout) =>
        (Chosen is null || environment == Chosen || (everywhereWithout && environment is null))
        && (Visible is null || (environment is not null && Visible.Contains(environment)));

    /// <summary>Narrows a series query to the search and environment, before its limit.</summary>
    /// <param name="query">The query of one kind of card.</param>
    /// <param name="everywhereWithout">Whether series that name no environment belong to every one.</param>
    /// <returns>The narrowed query.</returns>
    public MetricSeriesQuery Narrow(MetricSeriesQuery query, bool everywhereWithout) =>
        query with
        {
            BlockNameContains = Needle,
            Environment = Chosen,
            OrNoEnvironment = everywhereWithout,
            Environments = Visible,
            Blocks = Blocks,
            ServiceName = Kept(Service),
            HostName = Kept(Host),
        };

    private static string? Kept(string? name) => string.IsNullOrWhiteSpace(name) ? null : name.Trim();
}
