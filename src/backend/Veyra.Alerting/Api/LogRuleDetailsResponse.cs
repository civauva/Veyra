namespace Veyra.Alerting.Api;

/// <summary>
/// What an alert on a log query counted (ADR 0060 section 5): its rule as it is now, and the lines the rule matched
/// around the alert, each minute and over the rule's window, which is what the rule compares with its count.
/// </summary>
/// <param name="Id">The rule's ID.</param>
/// <param name="Name">The rule's name.</param>
/// <param name="Query">Its log query, which opens the lines in Explore.</param>
/// <param name="Comparison"><c>above</c> when it alerts on more lines than its count, <c>below</c> on fewer.</param>
/// <param name="Meaning">What its alert means, in the words of whoever wrote the rule.</param>
/// <param name="Fix">How to fix what it found.</param>
/// <param name="BucketSeconds">The width of each point: one minute, wider for long alerts.</param>
/// <param name="From">The start of the first point.</param>
/// <param name="To">The end of the last point.</param>
/// <param name="Points">One point per bucket, oldest first.</param>
public sealed record LogRuleDetailsResponse(
    Guid Id,
    string Name,
    string Query,
    string Comparison,
    string Meaning,
    string Fix,
    int BucketSeconds,
    DateTimeOffset From,
    DateTimeOffset To,
    IReadOnlyList<LogRulePointResponse> Points);
