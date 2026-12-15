using Veyra.Core.Overview;

namespace Veyra.Query.Overview;

/// <summary>
/// The parts of the Overview a board's tiles need (ADR 0046), so a board without host trends reads no host trends.
/// Needs attention reads the shell's snapshot and needs no part of this read.
/// </summary>
/// <param name="Figures">The figures, which need every list, the jobs, and the alert history.</param>
/// <param name="Activity">The request activity, from the services.</param>
/// <param name="Ingestion">The telemetry arriving, from the ingest counts.</param>
/// <param name="HostTrends">The hosts' resources, from the hosts.</param>
/// <param name="Pipelines">The latest run of each job.</param>
/// <param name="Collectors">The agents, for an Admin.</param>
/// <param name="Databases">The databases of every server.</param>
/// <param name="Applications">The first rows of the Services list, from the services (VEY-173).</param>
/// <param name="Infrastructure">The first rows of the Hosts and containers list, from the hosts (VEY-173).</param>
/// <param name="NeedsYou">
/// What needs you across every kind, from Inventory's list (ADR 0082): the Simple board's own list, not a tile of the
/// catalogue, since Simple's board is Veyra's and never saved.
/// </param>
internal sealed record OverviewParts(
    bool Figures,
    bool Activity,
    bool Ingestion,
    bool HostTrends,
    bool Pipelines,
    bool Collectors,
    bool Databases,
    bool Applications,
    bool Infrastructure,
    bool NeedsYou)
{
    /// <summary>
    /// The name of the Simple board's list of what needs you (ADR 0082). The read builds it, but no saved board
    /// holds it: it is not in the catalogue of tiles people arrange.
    /// </summary>
    public const string NeedsYouTile = "needsYou";

    /// <summary>Every part, for a caller that names no tiles, as before tiles.</summary>
    public static OverviewParts All { get; } = new(true, true, true, true, true, true, true, true, true, true);

    /// <summary>Whether the services list must be read.</summary>
    public bool Services => Figures || Activity || Applications;

    /// <summary>Whether the hosts list must be read.</summary>
    public bool Hosts => Figures || HostTrends || Infrastructure;

    /// <summary>Whether the databases list must be read.</summary>
    public bool DatabaseList => Figures || Databases;

    /// <summary>Whether the job runs must be read.</summary>
    public bool Jobs => Figures || Pipelines;

    /// <summary>
    /// The parts the named tiles need, or why the names cannot be read: a tile the catalogue does not know.
    /// </summary>
    /// <param name="tiles">The tiles, comma-separated, as the board names them; null for every part.</param>
    /// <param name="parts">The parts, when every name is known.</param>
    /// <returns>The unknown name, or <see langword="null"/> when every name is known.</returns>
    public static string? TryParse(string? tiles, out OverviewParts parts)
    {
        if (tiles is null)
        {
            parts = All;

            return null;
        }

        var names = tiles.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);

        foreach (var name in names)
        {
            if (name != NeedsYouTile && OverviewTileCatalog.Find(name) is null)
            {
                parts = All;

                return name;
            }
        }

        bool Has(string id) => names.Contains(id, StringComparer.Ordinal);

        parts = new OverviewParts(
            Has(OverviewTileCatalog.Figures),
            Has(OverviewTileCatalog.Activity),
            Has(OverviewTileCatalog.Ingestion),
            Has(OverviewTileCatalog.HostTrends),
            Has(OverviewTileCatalog.Pipelines),
            Has(OverviewTileCatalog.Collectors),
            Has(OverviewTileCatalog.Databases),
            Has(OverviewTileCatalog.Applications),
            Has(OverviewTileCatalog.Infrastructure),
            Has(NeedsYouTile));

        return null;
    }
}
