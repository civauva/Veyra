namespace Veyra.Alerting.NPlusOne;

/// <summary>
/// A stored N+1 (VEY-99, ADR 0039): a statement that one request of a service's route ran ten times or more, from the
/// first read that found it to the latest.
/// </summary>
/// <param name="Environment">The service's environment, or <see langword="null"/> when it names none.</param>
/// <param name="Service">The service.</param>
/// <param name="Method">The route's HTTP method, or <see langword="null"/>.</param>
/// <param name="Route">The route.</param>
/// <param name="Statement">The repeated statement, cut to <see cref="NPlusOneFindingStore.MaxStatement"/>.</param>
/// <param name="FirstSeen">When a read first found it.</param>
/// <param name="LastSeen">When a read last found it.</param>
/// <param name="MostCalls">The most calls in one request any read found.</param>
/// <param name="LatestCalls">The most calls in one request in the latest read that found it.</param>
/// <param name="Reads">How many reads found it.</param>
/// <param name="GoneAt">When a read of the service found it no longer repeated, or <see langword="null"/>.</param>
/// <param name="CameBackAt">When it was found again after it was gone, or <see langword="null"/>.</param>
internal sealed record NPlusOneFinding(
    string? Environment,
    string Service,
    string? Method,
    string Route,
    string Statement,
    DateTimeOffset FirstSeen,
    DateTimeOffset LastSeen,
    int MostCalls,
    int LatestCalls,
    int Reads,
    DateTimeOffset? GoneAt,
    DateTimeOffset? CameBackAt);
