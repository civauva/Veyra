using System.Security.Cryptography;
using System.Text;

namespace Veyra.Core.Security;

/// <summary>
/// Marks the reads Veyra's MCP server makes of its own REST API for an AI agent (ADR 0084). An agent key is accepted
/// on those reads only when they also carry this running process's secret, so a key sent straight to the REST API,
/// past the MCP server's masking, caps, and audit, is refused.
/// </summary>
public sealed class AgentCalls
{
    /// <summary>The header the in-process reads carry the secret in.</summary>
    public const string Header = "X-Veyra-Agent-Call";

    /// <summary>The prefix of an agent key, as <c>vya_…</c>.</summary>
    public const string KeyPrefix = "vya_";

    /// <summary>The claim that names the agent key a request was made with.</summary>
    public const string KeyClaim = "veyra.agent-key";

    /// <summary>The claim set when the key may read source code around a stack frame (ADR 0034).</summary>
    public const string SourceCodeClaim = "veyra.agent-key.code";

    /// <summary>The path Veyra serves MCP at.</summary>
    public const string McpPath = "/mcp";

    /// <summary>The authentication scheme of agent keys, which the Access module provides.</summary>
    public const string Scheme = "Veyra.Agent";

    private readonly byte[] _secret = RandomNumberGenerator.GetBytes(32);

    /// <summary>The secret, new each time Veyra starts and never written anywhere.</summary>
    public string Secret => Convert.ToHexString(_secret);

    /// <summary>Whether a header's value is this process's secret, compared in constant time.</summary>
    /// <param name="presented">The value the request carried, or null when it carried none.</param>
    /// <returns>True only for the secret itself.</returns>
    public bool Matches(string? presented) =>
        presented is not null
        && CryptographicOperations.FixedTimeEquals(Encoding.ASCII.GetBytes(presented), Encoding.ASCII.GetBytes(Secret));
}
