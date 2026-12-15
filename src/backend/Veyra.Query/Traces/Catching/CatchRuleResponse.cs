namespace Veyra.Query.Traces.Catching;

/// <summary>A catch rule of a browser app (ADR 0086), with what it caught.</summary>
/// <param name="Id">The rule's ID.</param>
/// <param name="Action">The action it catches, or null for any.</param>
/// <param name="Route">The page it catches clicks on, or null for any.</param>
/// <param name="OnlyMine">Whether it catches only one browser's clicks.</param>
/// <param name="SlowerThanMs">It catches only clicks slower than this, when set.</param>
/// <param name="FailedOnly">Whether it catches only clicks that failed.</param>
/// <param name="MaxTraces">How many it catches before it ends, when set.</param>
/// <param name="EndsAt">When it ends, whatever it caught.</param>
/// <param name="Caught">How many traces it caught, written every 10 seconds.</param>
/// <param name="Active">Whether it still catches.</param>
/// <param name="CreatedByName">Who made it.</param>
/// <param name="CreatedAt">When it was made.</param>
/// <param name="StoppedAt">When someone stopped it early, if they did.</param>
/// <param name="Mine">Whether the person asking made it.</param>
public sealed record CatchRuleResponse(
    Guid Id,
    string? Action,
    string? Route,
    bool OnlyMine,
    int? SlowerThanMs,
    bool FailedOnly,
    int? MaxTraces,
    DateTimeOffset EndsAt,
    int Caught,
    bool Active,
    string CreatedByName,
    DateTimeOffset CreatedAt,
    DateTimeOffset? StoppedAt,
    bool Mine);
