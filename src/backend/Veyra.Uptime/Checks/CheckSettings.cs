using Veyra.Core.Uptime;

namespace Veyra.Uptime.Checks;

/// <summary>
/// A check's settings once <see cref="CheckRules"/> accepted them: trimmed, with every default applied.
/// </summary>
/// <param name="Environment">The environment the check belongs to.</param>
/// <param name="Name">Its name, unique within the environment.</param>
/// <param name="Kind">What it checks; one of <see cref="CheckKinds"/>.</param>
/// <param name="Target">
/// A URL, a host and port, a name, a host, or the host a Windows service runs on, in lower case.
/// </param>
/// <param name="Service">The Windows service; <see langword="null"/> for the other kinds.</param>
/// <param name="ExpectStatus">The HTTP statuses that count as up; <see langword="null"/> for the other kinds.</param>
/// <param name="Keyword">Text an HTTP answer's body must hold; <see langword="null"/> for none.</param>
/// <param name="ExpectAddress">The address a DNS name must resolve to; <see langword="null"/> for any.</param>
/// <param name="IntervalSeconds">Seconds between runs.</param>
/// <param name="TimeoutSeconds">Seconds a run may take.</param>
/// <param name="FailuresToDown">Failures in a row that make the check down; always 1 for a Windows service.</param>
/// <param name="Enabled">Whether the check runs.</param>
/// <param name="OnMap">Whether the check is a block of the topology map.</param>
/// <param name="Watches">
/// The service or host the check watches; a Windows service always watches its host. <see langword="null"/> for
/// neither.
/// </param>
public sealed record CheckSettings(
    string Environment,
    string Name,
    string Kind,
    string Target,
    string? Service,
    string? ExpectStatus,
    string? Keyword,
    string? ExpectAddress,
    int IntervalSeconds,
    int TimeoutSeconds,
    int FailuresToDown,
    bool Enabled,
    bool OnMap = false,
    CheckWatches? Watches = null);
