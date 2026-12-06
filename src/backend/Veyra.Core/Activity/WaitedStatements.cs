namespace Veyra.Core.Activity;

/// <summary>The statements that waited in a period, the longest waited first.</summary>
/// <param name="Read">How many waiting session reads were read, the newest first.</param>
/// <param name="Statements">The statements.</param>
public sealed record WaitedStatements(int Read, IReadOnlyList<WaitedStatement> Statements);
