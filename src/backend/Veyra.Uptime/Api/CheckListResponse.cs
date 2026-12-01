namespace Veyra.Uptime.Api;

/// <summary>The checks a list asked for, and how many of the checks in its environments are in each state.</summary>
/// <param name="Checks">The checks: down first, then waiting, up, and paused, each by name.</param>
/// <param name="Up">How many checks are up, whatever state the list asked for.</param>
/// <param name="Down">How many are down.</param>
/// <param name="Waiting">How many wait for their first run or event.</param>
/// <param name="Paused">How many are switched off.</param>
public sealed record CheckListResponse(IReadOnlyList<CheckResponse> Checks, int Up, int Down, int Waiting, int Paused);
