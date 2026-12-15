namespace Veyra.Mcp.Calls;

/// <summary>Which calls the monitor lists.</summary>
/// <param name="From">The window's start.</param>
/// <param name="To">The window's end.</param>
/// <param name="KeyId">Only this key's calls; null for all.</param>
/// <param name="Tool">Only this tool's calls; null for all.</param>
/// <param name="Outcome">Only calls with this outcome; null for all.</param>
/// <param name="Before">The last call of the page before, for the next page; null for the first.</param>
/// <param name="Limit">The most calls.</param>
internal sealed record AgentCallFilter(
    DateTimeOffset From,
    DateTimeOffset To,
    Guid? KeyId,
    string? Tool,
    string? Outcome,
    (DateTimeOffset At, Guid Id)? Before,
    int Limit);
