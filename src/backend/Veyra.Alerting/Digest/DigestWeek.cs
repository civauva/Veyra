namespace Veyra.Alerting.Digest;

/// <summary>The week a digest covers: seven days that end when it is due.</summary>
/// <param name="From">The start, inclusive.</param>
/// <param name="To">The end, exclusive: the time the digest was due. It identifies the digest.</param>
internal sealed record DigestWeek(DateTimeOffset From, DateTimeOffset To);
