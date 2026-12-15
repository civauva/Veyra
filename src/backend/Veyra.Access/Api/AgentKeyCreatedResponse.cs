namespace Veyra.Access.Api;

/// <summary>A new agent key with its secret, which no other answer ever holds (ADR 0084).</summary>
/// <param name="Key">The key.</param>
/// <param name="Secret">The secret to give the agent, as <c>vya_…</c>.</param>
public sealed record AgentKeyCreatedResponse(AgentKeyResponse Key, string Secret);
