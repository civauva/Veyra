namespace Veyra.Core.Topology;

/// <summary>That a Veyra agent reads a database server (VEY-125, ADR 0043), as the Agents module keeps it.</summary>
/// <param name="Agent">The agent's name, such as "Built in" or "Company network".</param>
/// <param name="Host">The machine the agent runs on, as it reported it, or <see langword="null"/>.</param>
/// <param name="Engine">
/// The server's engine as its metrics name it: <c>microsoft.sql_server</c> or <c>postgresql</c>.
/// </param>
/// <param name="Server">The server's name in Veyra, which its database block carries.</param>
/// <param name="Environment">The environment its telemetry is filed under.</param>
/// <param name="Address">
/// The host name or IP address the agent connects to, as set up on Settings, or <see langword="null"/>. Calls that
/// reach this address reach this server (ADR 0068), and a host name says the machine it runs on.
/// </param>
/// <param name="Instance">Its named instance, or <see langword="null"/> when it is reached by port.</param>
public sealed record AgentRead(
    string Agent,
    string? Host,
    string Engine,
    string Server,
    string? Environment,
    string? Address = null,
    string? Instance = null);
