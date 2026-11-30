namespace Veyra.Core.Flow;

/// <summary>The database's and the traces' sizes (ADR 0045).</summary>
/// <param name="Database">The database's name, or <see langword="null"/> without a database.</param>
/// <param name="DatabaseBytes">The whole database's size, or <see langword="null"/> when it cannot be read.</param>
/// <param name="TraceBytes">The spans' size, every partition included, or <see langword="null"/>.</param>
/// <param name="TraceRetentionDays">How many days spans are kept.</param>
public sealed record StorageSizes(string? Database, long? DatabaseBytes, long? TraceBytes, int TraceRetentionDays);
