namespace Veyra.Core.LogQueries;

/// <summary>One term of a log query, with where it sits in the text so the bar can show and edit it.</summary>
/// <param name="Field">What it filters on.</param>
/// <param name="Op">
/// The operator: <c>:</c> (also written <c>=</c>), <c>!=</c>, <c>&gt;</c>, <c>&gt;=</c>, <c>&lt;</c>, <c>&lt;=</c>,
/// <c>in</c>, or <c>has</c>; <see langword="null"/> for a word or a phrase.
/// </param>
/// <param name="Value">
/// The value without its quotes; for <c>in</c>, the values joined by commas; for <c>has</c>, the attribute's name.
/// </param>
/// <param name="Start">Where the term starts in the text, as a UTF-16 offset from 0.</param>
/// <param name="End">Where it ends, exclusive.</param>
/// <param name="Key">The attribute's name, for <see cref="LogQueryField.Attribute"/> terms.</param>
public sealed record LogQueryTerm(
    LogQueryField Field,
    string? Op,
    string Value,
    int Start,
    int End,
    string? Key = null) : LogQueryNode(Start, End)
{
    /// <summary>Equal to the value; also written <c>=</c>.</summary>
    public const string Is = ":";

    /// <summary>Not equal to the value; a record without the attribute is not equal to it either.</summary>
    public const string IsNot = "!=";

    /// <summary>Greater than the value.</summary>
    public const string Above = ">";

    /// <summary>The value or more; for the level, that level or worse.</summary>
    public const string AtLeast = ">=";

    /// <summary>Less than the value.</summary>
    public const string Below = "<";

    /// <summary>The value or less.</summary>
    public const string AtMost = "<=";

    /// <summary>Any of <see cref="Values"/>.</summary>
    public const string In = "in";

    /// <summary>The attribute named by the value is present.</summary>
    public const string Has = "has";

    /// <summary>
    /// The values of an <c>in</c> term, in the order written; <see langword="null"/> for other terms.
    /// </summary>
    public IReadOnlyList<string>? Values { get; init; }

    /// <summary>
    /// Whether an unquoted <c>*</c> in the value stands for any run of characters. A wildcard matches the whole value
    /// of a field, and any one word of the message.
    /// </summary>
    public bool Wildcard { get; init; }

    /// <summary>Whether an odd number of <c>NOT</c>s stand over the term.</summary>
    public bool Negated { get; init; }

    /// <summary>Whether an <c>OR</c> stands over the term, so it alone does not have to match.</summary>
    public bool Alternative { get; init; }

    /// <summary>
    /// Whether the term filters as every term did before ADR 0060: <c>:</c> on a field, <c>&gt;=</c> on the level, a
    /// word, or a phrase, without a wildcard, ANDed with the others. Such terms keep their filters and their plans. An
    /// event type has no filter of its own, so it is never plain.
    /// </summary>
    public bool IsPlain =>
        Field != LogQueryField.Type
        && !Negated
        && !Alternative
        && !Wildcard
        && (Op is null or Is || (Op == AtLeast && Field == LogQueryField.Level));
}
