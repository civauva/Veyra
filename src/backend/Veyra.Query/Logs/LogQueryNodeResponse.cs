namespace Veyra.Query.Logs;

/// <summary>A part of a log query's tree (ADR 0060), so the bar can mark groups as well as terms.</summary>
/// <param name="Kind"><c>and</c>, <c>or</c>, <c>not</c>, or <c>term</c>.</param>
/// <param name="Start">Where the part starts in the text, brackets included.</param>
/// <param name="End">Where it ends, exclusive.</param>
/// <param name="Operands">
/// The parts below an <c>and</c>, an <c>or</c>, or a <c>not</c>; <see langword="null"/> for a term.
/// </param>
/// <param name="Term">For a term, its index in the response's <c>terms</c>; <see langword="null"/> otherwise.</param>
public sealed record LogQueryNodeResponse(
    string Kind,
    int Start,
    int End,
    IReadOnlyList<LogQueryNodeResponse>? Operands,
    int? Term);
