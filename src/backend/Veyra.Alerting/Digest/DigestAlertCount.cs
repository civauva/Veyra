namespace Veyra.Alerting.Digest;

/// <summary>The alerts of one environment over a digest's week.</summary>
/// <param name="Environment">The environment; <see langword="null"/> for alerts on no environment.</param>
/// <param name="Raised">Alerts opened in the week.</param>
/// <param name="Criticals">Of those, the ones that reached critical.</param>
/// <param name="Resolved">Alerts resolved in the week, wherever they opened.</param>
internal sealed record DigestAlertCount(string? Environment, int Raised, int Criticals, int Resolved);
