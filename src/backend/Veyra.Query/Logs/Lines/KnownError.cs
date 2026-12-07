using System.Text.RegularExpressions;

namespace Veyra.Query.Logs.Lines;

/// <summary>
/// One entry of the catalogue of known errors (ADR 0062): how its messages read, and what to say about it.
/// </summary>
/// <param name="Id">The entry's name, such as <c>sqlserver-deadlock-victim</c>.</param>
/// <param name="Pattern">
/// Its messages, in every language the entry knows. A group named <c>session</c> captures the SQL Server session.
/// </param>
/// <param name="Headline">What happened, in one sentence.</param>
/// <param name="Meaning">Why it happened; <c>{session}</c> is the session's own words.</param>
/// <param name="Fix">The steps that fix it, in order.</param>
internal sealed record KnownError(
    string Id,
    Regex Pattern,
    string Headline,
    string Meaning,
    IReadOnlyList<string> Fix);
