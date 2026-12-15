using Veyra.Query.Resources.Api;

namespace Veyra.Query.Overview.Api;

/// <summary>
/// The Console look's Overview in one read (ADR 0023): its figures, panels, and tables over one window, worked out on
/// the server from the same moment. A board that names its tiles gets only their parts; the others are null
/// (ADR 0046).
/// </summary>
/// <param name="From">The start of the period asked for.</param>
/// <param name="To">The end of the period.</param>
/// <param name="Figures">
/// The header figures, each with its change against the period before where it changes; null when no tile asked.
/// </param>
/// <param name="Activity">
/// The HTTP requests and server errors per step, across services with HTTP metrics; null when no tile asked.
/// </param>
/// <param name="Ingestion">
/// The log records, spans, and metric points stored per step; null when no tile asked, and for a person whose teams
/// see only some blocks, as they are counted per environment, not per block (ADR 0047).
/// </param>
/// <param name="HostTrends">
/// The hosts' average CPU and memory and the fullest disk per step; null when no tile asked.
/// </param>
/// <param name="Pipelines">The latest run of each job, failed ones first; null when no tile asked.</param>
/// <param name="Collectors">
/// Veyra's agents with their state; null for anyone but an Admin, who alone may see the agents (ADR 0019), and when
/// no tile asked.
/// </param>
/// <param name="Databases">One page of the databases of every server, worst first; null when no tile asked.</param>
/// <param name="Applications">
/// The first page of the Services list, as the list itself answers it, for the Services tile; null when no tile
/// asked (VEY-173).
/// </param>
/// <param name="Infrastructure">
/// The first page of the Hosts and containers list, as the list itself answers it, for the Infrastructure tile; null
/// when no tile asked (VEY-173).
/// </param>
/// <param name="NeedsYou">
/// What needs you across every kind, worst first, as Inventory lists it in Simple, and how many of each kind are fine:
/// the Simple board's one list (ADR 0082); null when the board did not name <c>needsYou</c>.
/// </param>
public sealed record OverviewResponse(
    DateTimeOffset From,
    DateTimeOffset To,
    OverviewFiguresResponse? Figures,
    OverviewSeriesResponse<ActivityPointResponse>? Activity,
    OverviewSeriesResponse<IngestionPointResponse>? Ingestion,
    OverviewSeriesResponse<HostTrendPointResponse>? HostTrends,
    IReadOnlyList<PipelineResponse>? Pipelines,
    IReadOnlyList<CollectorResponse>? Collectors,
    OverviewDatabasesResponse? Databases,
    ServiceListResponse? Applications,
    HostListResponse? Infrastructure,
    OverviewNeedsYouResponse? NeedsYou);
