namespace Veyra.Agents;

/// <summary>
/// A database server's name in Veyra is its identity: its telemetry, alerts, findings and history are keyed on it
/// (ADR 0072). It is set when the server is added and never changed; a display name labels it instead.
/// </summary>
internal static class ServerNameRules
{
    /// <summary>Rejects a change that would give a stored server another name.</summary>
    /// <param name="stored">The name the server was added with.</param>
    /// <param name="input">The name in the change, before trimming.</param>
    /// <exception cref="AgentsValidationException">The change names the server differently.</exception>
    public static void ThrowIfRenamed(string stored, string? input)
    {
        if (!string.Equals(stored, input?.Trim(), StringComparison.Ordinal))
        {
            throw new AgentsValidationException(
                "A server's name in Veyra stays as it was added; give it a display name on its page instead.");
        }
    }
}
