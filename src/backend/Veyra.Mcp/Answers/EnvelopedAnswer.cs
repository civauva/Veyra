namespace Veyra.Mcp.Answers;

/// <summary>An answer as an AI agent reads it (ADR 0084).</summary>
/// <param name="Text">The JSON text: the header and the data.</param>
/// <param name="Rows">The length of its longest list, before any cut.</param>
/// <param name="Masked">How many values were masked.</param>
/// <param name="Truncated">Whether it was cut to fit.</param>
internal sealed record EnvelopedAnswer(string Text, int Rows, int Masked, bool Truncated);
