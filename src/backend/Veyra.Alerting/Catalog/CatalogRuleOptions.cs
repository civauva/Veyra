namespace Veyra.Alerting.Catalog;

/// <summary>
/// The settings of one catalog rule, bound from <c>Veyra:Alerting:Catalog:{Setting}</c> (ADR 0020). A value left out
/// keeps the catalog's default.
/// </summary>
public sealed class CatalogRuleOptions
{
    /// <summary>Whether the rule runs; <see langword="null"/> for on.</summary>
    public bool? Enabled { get; set; }

    /// <summary>
    /// The warning level, in the Settings screen's unit for the rule; <see langword="null"/> for the default.
    /// </summary>
    public double? Warning { get; set; }

    /// <summary>
    /// The critical level, in the Settings screen's unit for the rule; <see langword="null"/> for the default.
    /// </summary>
    public double? Critical { get; set; }

    /// <summary>
    /// How many minutes in a row the level must be reached before an alert opens, for a rule that has a hold;
    /// <see langword="null"/> for the default.
    /// </summary>
    public int? HoldMinutes { get; set; }
}
