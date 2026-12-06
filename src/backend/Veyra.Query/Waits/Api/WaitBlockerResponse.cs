namespace Veyra.Query.Waits.Api;

/// <summary>The session a statement waited for most often.</summary>
/// <param name="SessionId">SQL Server's session ID.</param>
/// <param name="Program">The program it connected as, such as <c>billing-job</c>.</param>
/// <param name="Host">The machine it connected from.</param>
/// <param name="QueryHash">The statement it ran; empty when idle.</param>
/// <param name="Name">The name Veyra gives that statement; empty without one.</param>
/// <param name="Text">That statement's text; masked when the person's teams hide SQL text (ADR 0047).</param>
/// <param name="Samples">In how many of the waiting reads it was the blocker.</param>
public sealed record WaitBlockerResponse(
    int SessionId,
    string Program,
    string Host,
    string QueryHash,
    string Name,
    string Text,
    int Samples);
