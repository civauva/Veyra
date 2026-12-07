namespace Veyra.Query.Topology;

/// <summary>The machine and instance a database server's address names (ADR 0068).</summary>
/// <param name="Machine">The machine: a host name or an IP address, without a port.</param>
/// <param name="Instance">The named instance, or <see langword="null"/>.</param>
/// <param name="IsLocal">
/// Whether it is the local machine of whoever connects: <c>localhost</c>, <c>.</c>, or a loopback address.
/// </param>
/// <param name="IsIp">Whether the machine is an IP address, which names no host.</param>
internal sealed record ServerAddress(string Machine, string? Instance, bool IsLocal, bool IsIp);
