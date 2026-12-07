namespace Veyra.Query.Logs.Lines;

/// <summary>
/// What a known error in a log line means and how to fix it (ADR 0062).
/// </summary>
/// <param name="Id">The catalogue entry, such as <c>sqlserver-deadlock-victim</c>.</param>
/// <param name="Headline">What happened, in one sentence.</param>
/// <param name="Meaning">Why it happened.</param>
/// <param name="Fix">The steps that fix it, in order.</param>
/// <param name="Session">The SQL Server session the message names, or <see langword="null"/>.</param>
internal sealed record LineDiagnosis(
    string Id,
    string Headline,
    string Meaning,
    IReadOnlyList<string> Fix,
    int? Session);
