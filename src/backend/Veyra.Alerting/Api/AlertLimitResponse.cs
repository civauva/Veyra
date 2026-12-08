namespace Veyra.Alerting.Api;

/// <summary>
/// The limits of one rule as they apply to a thing (ADR 0070), in the rule's unit: a ratio from 0 to 1, seconds, days,
/// or a count, as the rule measures.
/// </summary>
/// <param name="Rule">The rule's name, such as <c>db-backup-age</c>.</param>
/// <param name="Advice">Where advice is raised; <see langword="null"/> when the rule raises none.</param>
/// <param name="Warning">Where a warning is raised; <see langword="null"/> when the rule raises none.</param>
/// <param name="Critical">Where a critical alert is raised; <see langword="null"/> when the rule raises none.</param>
/// <param name="WindowMinutes">How many minutes the rule measures over.</param>
/// <param name="LowerIsWorse">Whether a lower value is worse, such as days left.</param>
/// <param name="Enabled">Whether the rule runs at all.</param>
/// <param name="Ignored">Whether the rule is ignored on the whole thing now (ADR 0031).</param>
public sealed record AlertLimitResponse(
    string Rule,
    double? Advice,
    double? Warning,
    double? Critical,
    double WindowMinutes,
    bool LowerIsWorse,
    bool Enabled,
    bool Ignored);
