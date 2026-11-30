namespace Veyra.Query.Queries.Api;

/// <summary>A statement a tuning item helps (ADR 0044).</summary>
/// <param name="QueryHash">Its query hash, which opens its page.</param>
/// <param name="Name">What it does, in a few words.</param>
/// <param name="Seconds">Its time over the range.</param>
public sealed record TuningStatementResponse(string QueryHash, string Name, double Seconds);
