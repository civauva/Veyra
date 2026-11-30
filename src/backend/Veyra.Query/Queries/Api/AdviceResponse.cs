namespace Veyra.Query.Queries.Api;

/// <summary>One piece of tuning advice for a statement (ADR 0044): what is wrong, why it costs time, and what to do.</summary>
/// <param name="Kind">
/// The rule, such as <c>key-lookup</c>, <c>large-scan</c>, <c>unseekable</c>, <c>scalar-function</c>,
/// <c>costly-sort</c>, <c>no-statistics</c>, <c>optimizer-timeout</c>, <c>memory-grant</c>, <c>waiting</c>,
/// <c>heavy-reads</c>, <c>missing-index</c>, <c>implicit-conversion</c>, <c>spill</c>, <c>no-join-predicate</c>,
/// <c>regression</c>, or, merged on the server's list, <c>index</c>.
/// </param>
/// <param name="Severity"><c>warning</c>, then <c>caution</c>.</param>
/// <param name="Title">One line.</param>
/// <param name="Why">Why it costs time.</param>
/// <param name="Fix">What to do, in words.</param>
/// <param name="Script">A statement for a DBA to review and run, such as <c>CREATE INDEX</c>; null without one.</param>
/// <param name="Share">The statement's share of the server's statement time in the range: what fixing it can save at
/// most, from 0 to 1.</param>
public sealed record AdviceResponse(
    string Kind,
    string Severity,
    string Title,
    string Why,
    string Fix,
    string? Script,
    double Share)
{
    /// <summary>The index the advice adds or extends, so the server's list can merge advice per table.</summary>
    public AdviceIndexResponse? Index { get; init; }
}
