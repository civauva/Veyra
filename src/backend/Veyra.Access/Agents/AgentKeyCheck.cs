using Veyra.Core.Security;

namespace Veyra.Access.Agents;

/// <summary>The outcome of checking a presented agent key (ADR 0084).</summary>
/// <param name="Key">The key, when it holds.</param>
/// <param name="Access">What it may read, when it holds.</param>
/// <param name="Refusal">Why it is refused, in words safe to tell the agent; null when it holds.</param>
internal sealed record AgentKeyCheck(AgentKey? Key, CallerAccess? Access, string? Refusal)
{
    /// <summary>A refused key.</summary>
    /// <param name="reason">Why.</param>
    /// <returns>The outcome.</returns>
    public static AgentKeyCheck Refused(string reason) => new(null, null, reason);
}
