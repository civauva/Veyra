namespace Veyra.Query.Logs.Lines.Api;

/// <summary>
/// What a known error in a log line means and how to fix it, from Veyra's catalogue (ADR 0062).
/// </summary>
/// <param name="Id">The catalogue entry, such as <c>sqlserver-deadlock-victim</c>.</param>
/// <param name="Headline">What happened, in one sentence.</param>
/// <param name="Meaning">Why it happened.</param>
/// <param name="Fix">The steps that fix it, in order.</param>
/// <param name="Session">The SQL Server session the message names, or <see langword="null"/>.</param>
/// <param name="Deadlock">
/// The deadlock this line lost, as a monitored SQL Server recorded it, or <see langword="null"/> when none was found or
/// the person may not see the server.
/// </param>
public sealed record LineDiagnosisResponse(
    string Id,
    string Headline,
    string Meaning,
    IReadOnlyList<string> Fix,
    int? Session,
    LineDeadlockResponse? Deadlock);
