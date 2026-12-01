namespace Veyra.Uptime.Checks;

/// <summary>What a check watches, as an Editor sends it, before <see cref="CheckRules"/> reads it (VEY-150).</summary>
/// <param name="Kind"><c>service</c> or <c>host</c>; nothing when the check watches neither.</param>
/// <param name="Name">The service's or the host's name.</param>
public sealed record CheckWatchesInput(string? Kind, string? Name);
