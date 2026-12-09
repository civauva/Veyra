namespace Veyra.Query.Topology.Catalog;

/// <summary>
/// The ways the map may be laid out (ADR 0074), chosen by Admins for everyone and saved with the catalog.
/// </summary>
public static class TopologyLayouts
{
    /// <summary>Drawn from what arrives: a new block takes a free place, a quiet one fades for 7 days.</summary>
    public const string Open = "open";

    /// <summary>As arranged: telemetry never adds, moves, or removes a block.</summary>
    public const string Fixed = "fixed";

    /// <summary>As arranged, and a block seen for the first time takes a free place, marked new.</summary>
    public const string FixedWithNew = "fixed-new";

    /// <summary>Every layout, in the order the menu offers them.</summary>
    public static readonly string[] All = [Fixed, FixedWithNew, Open];

    /// <summary>Whether a layout keeps the drawing as arranged.</summary>
    /// <param name="layout">The layout.</param>
    /// <returns><see langword="true"/> for <see cref="Fixed"/> and <see cref="FixedWithNew"/>.</returns>
    public static bool IsFixed(string? layout) => layout is Fixed or FixedWithNew;
}
