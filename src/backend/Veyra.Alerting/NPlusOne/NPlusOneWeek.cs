namespace Veyra.Alerting.NPlusOne;

/// <summary>The N+1s that began in a window or came back in it, for the weekly digest (VEY-123).</summary>
/// <param name="Found">How many began or came back.</param>
/// <param name="Busiest">The busiest of them, the most calls in one request first.</param>
internal sealed record NPlusOneWeek(int Found, IReadOnlyList<NPlusOneFinding> Busiest);
