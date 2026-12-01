namespace Veyra.Agents.Collector;

/// <summary>
/// An agent whose host has a Windows service checked (ADR 0049): it reads the Service Control Manager's events and
/// sends them to Veyra's uptime checks.
/// </summary>
/// <param name="Environment">The environment the host belongs to, which the events carry.</param>
internal sealed record ServiceWatch(string Environment);
