namespace Veyra.Uptime.Api;

/// <summary>A time a check was down.</summary>
/// <param name="StartedAt">When it went down.</param>
/// <param name="EndedAt">When it was up again; null while it is still down.</param>
/// <param name="Seconds">How long it was down, or has been so far.</param>
/// <param name="Detail">What the run that made it down found wrong.</param>
public sealed record OutageResponse(DateTimeOffset StartedAt, DateTimeOffset? EndedAt, long Seconds, string? Detail);
