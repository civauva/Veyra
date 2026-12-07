namespace Veyra.Query.Logs;

/// <summary>One term of a log query and its place in the text (ADR 0024, ADR 0060).</summary>
/// <param name="Field">
/// <c>text</c> for a word or phrase; otherwise <c>service</c>, <c>environment</c>, <c>host</c>, <c>level</c>,
/// <c>trace</c>, <c>span</c>, <c>stack</c>, or <c>attribute</c>.
/// </param>
/// <param name="Op">
/// <c>:</c>, <c>!=</c>, <c>&gt;</c>, <c>&gt;=</c>, <c>&lt;</c>, <c>&lt;=</c>, <c>in</c>, or <c>has</c>;
/// <see langword="null"/> for a word or phrase.
/// </param>
/// <param name="Value">The value without its quotes and escapes; for <c>in</c>, the values joined by commas.</param>
/// <param name="Start">Where the term starts in the text, as a UTF-16 offset from 0, as JavaScript counts.</param>
/// <param name="End">Where it ends, exclusive.</param>
/// <param name="Key">The attribute's key, for <c>attribute</c> terms only.</param>
public sealed record LogQueryTermResponse(string Field, string? Op, string Value, int Start, int End, string? Key)
{
    /// <summary>The values of an <c>in</c> term; <see langword="null"/> for other terms.</summary>
    public IReadOnlyList<string>? Values { get; init; }

    /// <summary>Whether an unquoted <c>*</c> in the value is a wildcard.</summary>
    public bool Wildcard { get; init; }

    /// <summary>Whether the term stands under an odd number of <c>NOT</c>s, so records must not match it.</summary>
    public bool Negated { get; init; }

    /// <summary>Whether an <c>OR</c> stands over the term, so it is one of several alternatives.</summary>
    public bool Alternative { get; init; }
}
