namespace Veyra.Query.Overview;

/// <summary>
/// How many rows the Overview's tables ask for. The screen asks for as many as fit in their tiles, so a large screen
/// shows more and a small one no fewer than the defaults (VEY-81).
/// </summary>
/// <param name="Databases">The most databases to list.</param>
/// <param name="Pipelines">The most pipelines to list.</param>
/// <param name="Services">The most services Applications lists (VEY-173).</param>
/// <param name="Hosts">The most hosts and containers Infrastructure lists (VEY-173).</param>
/// <param name="Things">The most things What needs you lists (ADR 0082).</param>
internal sealed record OverviewRows(int Databases, int Pipelines, int Services, int Hosts, int Things)
{
    /// <summary>The most rows a table may ask for: a tall screen's worth, and a bound on the answer's size.</summary>
    public const int Most = 50;

    // The services, hosts, or things a laptop's tile has room for, as the screen's own least.
    private const int _listRows = 8;

    /// <summary>The rows when the screen asks for none: what fits a laptop.</summary>
    public static OverviewRows Default { get; } =
        new(OverviewDatabases.MaxItems, OverviewJobs.MaxPipelines, _listRows, _listRows, _listRows);
}
