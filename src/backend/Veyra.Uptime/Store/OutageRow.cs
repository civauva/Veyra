namespace Veyra.Uptime.Store;

/// <summary>A time a check was down.</summary>
/// <param name="StartedAt">When it went down.</param>
/// <param name="EndedAt">When it was up again; <see langword="null"/> while it is still down.</param>
/// <param name="Detail">What the run that made it down found wrong.</param>
internal sealed record OutageRow(DateTimeOffset StartedAt, DateTimeOffset? EndedAt, string? Detail);
