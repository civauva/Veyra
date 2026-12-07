namespace Veyra.Query.Logs;

/// <summary>
/// A log query refused because its checked terms would step over too many records (ADR 0060, section 3), with what
/// would make it fast.
/// </summary>
/// <param name="Title">What was refused and why, in one sentence.</param>
/// <param name="Hints">What to change, most useful first.</param>
/// <param name="CheckedRecords">The records the query would check, exact or estimated.</param>
/// <param name="Limit">The most records a query may check: <c>Query.MaxCheckedRecords</c>.</param>
/// <param name="Range">
/// The longest range, ending where the query's range ends, that would fit; <see langword="null"/> when none would.
/// </param>
internal sealed record LogQueryRefusal(
    string Title,
    IReadOnlyList<string> Hints,
    long CheckedRecords,
    int Limit,
    TimeSpan? Range);
