using Veyra.Mcp.Calls;

namespace Veyra.Mcp.Api;

/// <summary>One call an AI agent made, as the AI access monitor shows it.</summary>
/// <param name="Id">The call's ID.</param>
/// <param name="At">When.</param>
/// <param name="KeyId">The agent key.</param>
/// <param name="KeyName">The key's name.</param>
/// <param name="Tool">The tool.</param>
/// <param name="Arguments">The arguments, as JSON text.</param>
/// <param name="Outcome"><c>answered</c>, <c>refused</c>, or <c>failed</c>.</param>
/// <param name="Status">The HTTP status the read answered with.</param>
/// <param name="Rows">The rows of its longest list.</param>
/// <param name="Bytes">The size of what the agent got.</param>
/// <param name="Masked">Values masked.</param>
/// <param name="Truncated">Whether the answer was cut to fit.</param>
/// <param name="DurationMs">How long it took.</param>
/// <param name="Answer">Exactly what the agent got: only when one call is opened, and only for 7 days.</param>
public sealed record AgentCallResponse(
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
    string? Answer)
{
    internal static AgentCallResponse From(AgentCall call) => new(
        call.Id,
        call.At,
        call.KeyId,
        call.KeyName,
        call.Tool,
        call.Arguments,
        call.Outcome,
        call.Status,
        call.Rows,
        call.Bytes,
        call.Masked,
        call.Truncated,
        call.DurationMs,
        call.Answer);
}
