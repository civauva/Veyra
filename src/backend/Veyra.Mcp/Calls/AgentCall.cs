namespace Veyra.Mcp.Calls;

/// <summary>One call an AI agent made to a tool, as the AI access monitor shows it (ADR 0084).</summary>
/// <param name="Id">The call's ID.</param>
/// <param name="At">When it was made.</param>
/// <param name="KeyId">The agent key it was made with.</param>
/// <param name="KeyName">The key's name when it was made.</param>
/// <param name="Tool">The tool.</param>
/// <param name="Arguments">The arguments the agent gave, as JSON.</param>
/// <param name="Outcome"><c>answered</c>, <c>refused</c>, or <c>failed</c>.</param>
/// <param name="Status">The status the read answered with.</param>
/// <param name="Rows">The rows of its longest list.</param>
/// <param name="Bytes">The size of the answer the agent got.</param>
/// <param name="Masked">How many values were masked.</param>
/// <param name="Truncated">Whether the answer was cut to fit.</param>
/// <param name="DurationMs">How long it took.</param>
/// <param name="Answer">Exactly what the agent got; null once it is past the days answers are kept.</param>
internal sealed record AgentCall(
    Guid Id,
    DateTimeOffset At,
    Guid KeyId,
    string KeyName,
    string Tool,
    string Arguments,
    string Outcome,
    int Status,
    int Rows,
    int Bytes,
    int Masked,
    bool Truncated,
    int DurationMs,
    string? Answer);
