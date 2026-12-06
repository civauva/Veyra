namespace Veyra.Core.Activity;

/// <summary>The session a statement waited for most often, as the live view saw it in the same reads.</summary>
/// <param name="SessionId">SQL Server's session ID.</param>
/// <param name="Program">The program it connected as.</param>
/// <param name="Host">The machine it connected from.</param>
/// <param name="QueryHash">The statement it ran, or its last batch's; empty when idle.</param>
/// <param name="Text">That statement's text; empty when none was seen.</param>
/// <param name="Samples">In how many of the statement's waiting reads it was the blocker.</param>
public sealed record WaitBlocker(int SessionId, string Program, string Host, string QueryHash, string Text, int Samples);
