namespace Veyra.Query.Code;

/// <summary>What reading the code around a frame gave (ADR 0034).</summary>
/// <param name="Outcome">How it went.</param>
/// <param name="Problem">What went wrong, in plain words; <see langword="null"/> when the lines were read.</param>
/// <param name="Lines">The lines, when they were read.</param>
/// <param name="Source">The code source they were read through, when they were read.</param>
internal sealed record CodeRead(CodeReadOutcome Outcome, string? Problem, CodeLines? Lines, CodeSource? Source = null)
{
    /// <summary>A failure with what went wrong.</summary>
    /// <param name="outcome">How it went.</param>
    /// <param name="problem">What went wrong, in plain words.</param>
    /// <returns>The result.</returns>
    public static CodeRead Failed(CodeReadOutcome outcome, string problem) => new(outcome, problem, null);
}
