namespace Veyra.Alerting.Digest;

/// <summary>A database whose last full backup is old, for the digest's Hosts and databases part (VEY-123).</summary>
/// <param name="Server">The server, as its block names it, such as <c>sql-prod-01</c>.</param>
/// <param name="Environment">Its environment, or <see langword="null"/>.</param>
/// <param name="Database">The database.</param>
/// <param name="AgeSeconds">Seconds since its last full backup.</param>
internal sealed record DigestBackup(string Server, string? Environment, string Database, double AgeSeconds);
