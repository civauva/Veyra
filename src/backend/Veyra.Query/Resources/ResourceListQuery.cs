using Veyra.Core.Alerts;
using Veyra.Core.Security;
using Veyra.Query.Metrics;

namespace Veyra.Query.Resources;

/// <summary>What every resource list is asked for (ADR 0022); the controller has checked each part.</summary>
/// <param name="Environment">
/// The environment chosen in the top bar, or null for all. Hosts, containers, and database servers that name none
/// belong to every one; services must name it.
/// </param>
/// <param name="Span">The window the figures cover.</param>
/// <param name="Health">The health chips chosen.</param>
/// <param name="Search">Text an item's name must hold, in any case; null for every item.</param>
/// <param name="Sort"><c>worst</c> (also when null) or <c>name</c>.</param>
/// <param name="Cursor">The cursor of the previous page; null for the first.</param>
/// <param name="Limit">The most items on the page.</param>
/// <param name="Visible">
/// The environments the person sees (ADR 0047), or null for every one. Items outside them, and items that name no
/// environment, are left out for a person who does not see every environment.
/// </param>
/// <param name="Blocks">
/// The blocks the person sees within those environments (ADR 0047), or null for every one; only they are listed.
/// </param>
internal sealed record ResourceListQuery(
    string? Environment,
    MetricSpan Span,
    ResourceHealthFilter Health,
    string? Search,
    string? Sort,
    string? Cursor,
    int Limit,
    IReadOnlyList<string>? Visible = null,
    VisibleBlocks? Blocks = null)
{
    /// <summary>The environment, or null when it is blank.</summary>
    public string? Chosen => string.IsNullOrWhiteSpace(Environment) ? null : Environment.Trim();

    /// <summary>The search without its surrounding spaces, or null when it is blank.</summary>
    public string? Needle => string.IsNullOrWhiteSpace(Search) ? null : Search.Trim();

    /// <summary>Whether a name holds the search.</summary>
    /// <param name="name">The name.</param>
    /// <returns><see langword="true"/> when it does, or when there is no search.</returns>
    public bool Matches(string name) =>
        Needle is null || name.Contains(Needle, StringComparison.OrdinalIgnoreCase);

    /// <summary>Whether the person sees an environment; one that names none only when they see every one.</summary>
    /// <param name="environment">The environment, if any.</param>
    /// <returns><see langword="true"/> when they do.</returns>
    public bool Sees(string? environment) =>
        Visible is null || (environment is not null && Visible.Contains(environment));

    /// <summary>Whether the person sees a block: its environment, and the block within it (ADR 0047).</summary>
    /// <param name="kind">The block's kind.</param>
    /// <param name="environment">Its environment, if any.</param>
    /// <param name="name">Its name.</param>
    /// <returns><see langword="true"/> when they do.</returns>
    public bool SeesBlock(AlertBlockKind kind, string? environment, string name) =>
        Sees(environment) && (Blocks is null || Blocks.Sees(kind, environment, name));

    /// <summary>Whether an item belongs to the chosen environment.</summary>
    /// <param name="environment">The item's environment, if any.</param>
    /// <param name="everywhereWithout">Whether an item that names none belongs to every environment.</param>
    /// <returns><see langword="true"/> when it does, or when no environment is chosen.</returns>
    public bool Holds(string? environment, bool everywhereWithout) =>
        Chosen is null || environment == Chosen || (everywhereWithout && environment is null);
}
