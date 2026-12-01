namespace Veyra.Uptime.Checks;

/// <summary>A check as an Editor sends it to be added or changed, before <see cref="CheckRules"/> reads it.</summary>
/// <param name="Environment">The environment the check belongs to.</param>
/// <param name="Name">Its name, unique within the environment.</param>
/// <param name="Kind">What it checks; one of <see cref="CheckKinds"/>.</param>
/// <param name="Target">A URL, a host and port, a name, a host, or the host a Windows service runs on.</param>
public sealed record CheckInput(string? Environment, string? Name, string? Kind, string? Target)
{
    /// <summary>The Windows service, by its key name or its display name.</summary>
    public string? Service { get; init; }

    /// <summary>The HTTP statuses that count as up, such as <c>200-399</c>; the default when empty.</summary>
    public string? ExpectStatus { get; init; }

    /// <summary>Text an HTTP answer's body must hold; none when empty.</summary>
    public string? Keyword { get; init; }

    /// <summary>The address a DNS name must resolve to; any when empty.</summary>
    public string? ExpectAddress { get; init; }

    /// <summary>Seconds between runs; 60 when not given.</summary>
    public int? IntervalSeconds { get; init; }

    /// <summary>Seconds a run may take; 10 when not given.</summary>
    public int? TimeoutSeconds { get; init; }

    /// <summary>Failures in a row that make the check down; 2 when not given.</summary>
    public int? FailuresToDown { get; init; }

    /// <summary>Whether the check runs; on when not given.</summary>
    public bool? Enabled { get; init; }

    /// <summary>Whether the check is a block of the topology map; off when not given.</summary>
    public bool? OnMap { get; init; }

    /// <summary>
    /// The service or host the check watches; nothing for neither. A Windows service always watches its host.
    /// </summary>
    public CheckWatchesInput? Watches { get; init; }
}
