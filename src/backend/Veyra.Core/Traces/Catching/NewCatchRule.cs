namespace Veyra.Core.Traces.Catching;

/// <summary>A catch rule to make (ADR 0086), checked by the caller.</summary>
/// <param name="Service">The browser app's service.</param>
/// <param name="Environment">The browser app's environment.</param>
/// <param name="Action">The action to catch, or <see langword="null"/> for any.</param>
/// <param name="Route">The page to catch clicks on, or <see langword="null"/> for any.</param>
/// <param name="OnlyMine">Whether to catch only the clicks of the maker's own browser.</param>
/// <param name="SlowerThanMs">Catch only clicks slower than this, when set.</param>
/// <param name="FailedOnly">Whether to catch only clicks that failed.</param>
/// <param name="MaxTraces">How many traces to catch before it ends, when set.</param>
/// <param name="EndsAt">When it ends.</param>
/// <param name="CreatedBy">Who makes it.</param>
/// <param name="CreatedByName">Their name, to show.</param>
public sealed record NewCatchRule(
    string Service,
    string Environment,
    string? Action,
    string? Route,
    bool OnlyMine,
    int? SlowerThanMs,
    bool FailedOnly,
    int? MaxTraces,
    DateTimeOffset EndsAt,
    Guid CreatedBy,
    string CreatedByName);
