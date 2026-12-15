namespace Veyra.Core.Traces.Catching;

/// <summary>
/// A rule that has a browser app trace the clicks it names (ADR 0086), until it has caught enough or its time is up.
/// </summary>
/// <param name="Id">The rule's ID, which the traces it catches carry as <c>veyra.catch</c>.</param>
/// <param name="Service">The browser app's service.</param>
/// <param name="Environment">The browser app's environment.</param>
/// <param name="Action">The action it catches, or <see langword="null"/> for any.</param>
/// <param name="Route">The page it catches clicks on, as a route template, or <see langword="null"/> for any.</param>
/// <param name="OnlyMine">
/// Whether it catches only the clicks of the browser its maker opened with the rule's link, rather than every visitor's.
/// </param>
/// <param name="CodeHash">
/// For a rule of one browser, the SHA-256 hash of its catch code in lower-case hex; the code itself is never stored.
/// </param>
/// <param name="SlowerThanMs">Catches only clicks slower than this, when set.</param>
/// <param name="FailedOnly">Whether it catches only clicks that failed.</param>
/// <param name="MaxTraces">How many traces it catches before it ends, when set.</param>
/// <param name="EndsAt">When it ends, whatever it caught.</param>
/// <param name="Caught">How many traces it has caught.</param>
/// <param name="CreatedBy">Who made it.</param>
/// <param name="CreatedByName">Their name when they made it, to show.</param>
/// <param name="CreatedAt">When it was made.</param>
/// <param name="StoppedAt">When someone stopped it early, if they did.</param>
public sealed record CatchRule(
    Guid Id,
    string Service,
    string Environment,
    string? Action,
    string? Route,
    bool OnlyMine,
    string? CodeHash,
    int? SlowerThanMs,
    bool FailedOnly,
    int? MaxTraces,
    DateTimeOffset EndsAt,
    int Caught,
    Guid CreatedBy,
    string CreatedByName,
    DateTimeOffset CreatedAt,
    DateTimeOffset? StoppedAt)
{
    /// <summary>How many rules a browser app may have active at once.</summary>
    public const int MaxActive = 10;

    /// <summary>Whether the rule still catches at a moment.</summary>
    /// <param name="now">The moment.</param>
    /// <returns>
    /// <see langword="true"/> before its end, when nobody stopped it and it has not caught as many as it may.
    /// </returns>
    public bool IsActive(DateTimeOffset now) =>
        StoppedAt is null && now < EndsAt && (MaxTraces is not { } most || Caught < most);
}
