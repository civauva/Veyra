namespace Veyra.Alerting.NPlusOne;

/// <summary>Which stored N+1 findings to read: one service's, found in a window.</summary>
/// <param name="Service">The service.</param>
/// <param name="Environments">Only these environments, or <see langword="null"/> for every one.</param>
/// <param name="From">The start of the window.</param>
/// <param name="To">The end of the window.</param>
/// <param name="Limit">The most findings.</param>
internal sealed record NPlusOneFindingQuery(
    string Service,
    IReadOnlyList<string>? Environments,
    DateTimeOffset From,
    DateTimeOffset To,
    int Limit);
